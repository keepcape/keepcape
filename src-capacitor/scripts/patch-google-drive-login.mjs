import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const file = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../node_modules/@capgo/capacitor-social-login/android/src/main/java/ee/forgr/capacitor/social/login/GoogleProvider.java',
)

const source = readFileSync(file, 'utf8')
if (source.includes('private void loginOffline(PluginCall call)')) {
  process.exit(0)
}

const scopeAnchor = '        this.scopes = uniqueScopes.toArray(new String[0]);\n\n        // Build credential request'
const scopePatch = `        this.scopes = uniqueScopes.toArray(new String[0]);

        // Offline Drive consent only needs AuthorizationClient. Credential Manager would show a second account picker
        // and often fails with "Account reauth failed" when this Google account already signed in.
        if (this.mode == GoogleProviderLoginType.OFFLINE) {
            loginOffline(call);
            return;
        }

        // Build credential request`

const resultAnchor = `        try {
            AuthorizationResult authorizationResult = Identity.getAuthorizationClient(this.activity).getAuthorizationResultFromIntent(data);
            future.set(authorizationResult);
        } catch (ApiException e) {
            Log.e(LOG_TAG, "Cannot get getAuthorizationResultFromIntent", e);
            future.setException(new RuntimeException("Cannot get getAuthorizationResultFromIntent"));
        }
    }`

const resultPatch = `        if (data == null) {
            future.setException(new RuntimeException("Google Sign-In cancelled by user"));
            return;
        }

        try {
            AuthorizationResult authorizationResult = Identity.getAuthorizationClient(this.activity).getAuthorizationResultFromIntent(data);
            future.set(authorizationResult);
        } catch (ApiException e) {
            Log.e(LOG_TAG, "Cannot get getAuthorizationResultFromIntent status=" + e.getStatusCode(), e);
            if (e.getStatusCode() == 12501 || e.getStatusCode() == 16) {
                future.setException(new RuntimeException("Google Sign-In cancelled by user"));
                return;
            }
            String statusMessage = e.getStatus() != null ? e.getStatus().getStatusMessage() : e.getMessage();
            future.setException(
                new RuntimeException(
                    "Cannot get getAuthorizationResultFromIntent status=" + e.getStatusCode() + " " + statusMessage
                )
            );
        }
    }

    /** One system account and consent sheet. Returns a server auth code for the backend. */
    private void loginOffline(PluginCall call) {
        JSONObject options = call.getObject("options", new JSObject());
        boolean forceRefreshToken = false;
        try {
            forceRefreshToken = options != null && options.has("forceRefreshToken") && options.getBoolean("forceRefreshToken");
        } catch (JSONException e) {
            call.reject("Error parsing forceRefreshToken option: " + e.getMessage());
            return;
        }
        // AuthorizationClient rejects the short names email/profile. Use the scope URIs only.
        GoogleProvider.this.scopes = new String[] {
            "openid",
            "https://www.googleapis.com/auth/userinfo.email",
            "https://www.googleapis.com/auth/userinfo.profile",
            "https://www.googleapis.com/auth/drive.file"
        };

        ListenableFuture<AuthorizationResult> future = getAuthorizationResult(forceRefreshToken);
        ExecutorService executor = Executors.newSingleThreadExecutor();
        executor.execute(
            new Runnable() {
                @Override
                public void run() {
                    try {
                        AuthorizationResult authResult = future.get();
                        if (authResult.getServerAuthCode() == null) {
                            call.reject("Failed to get serverAuthCode");
                            return;
                        }
                        JSObject response = new JSObject();
                        response.put("provider", "google");
                        JSObject resultObj = new JSObject();
                        resultObj.put("responseType", "offline");
                        resultObj.put("serverAuthCode", authResult.getServerAuthCode());
                        response.put("result", resultObj);
                        call.resolve(response);
                    } catch (Exception e) {
                        String message = e.getMessage() != null ? e.getMessage() : "";
                        Throwable cause = e.getCause();
                        String causeMessage = cause != null && cause.getMessage() != null ? cause.getMessage() : "";
                        String combined = (message + " " + causeMessage).toLowerCase();
                        if (combined.contains("cancel")) {
                            call.reject("Google Sign-In cancelled by user", USER_CANCELLED_CODE);
                            return;
                        }
                        call.reject("Error retrieving access token: " + message);
                    } finally {
                        executor.shutdown();
                    }
                }
            }
        );
    }`

if (!source.includes(scopeAnchor) || !source.includes(resultAnchor)) {
  throw new Error('GoogleProvider.java no longer matches the Drive login patch')
}

writeFileSync(file, source.replace(scopeAnchor, scopePatch).replace(resultAnchor, resultPatch))
