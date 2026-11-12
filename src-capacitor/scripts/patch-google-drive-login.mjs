import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const file = resolve(
  root,
  '../node_modules/@capgo/capacitor-social-login/android/src/main/java/ee/forgr/capacitor/social/login/GoogleProvider.java',
)
const gradleFile = resolve(
  root,
  '../node_modules/@capgo/capacitor-social-login/android/build.gradle',
)

const source = readFileSync(file, 'utf8')
const loginOfflineReady = source.includes('private void loginOffline(PluginCall call)')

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

let next = source
if (!loginOfflineReady) {
  if (!next.includes(scopeAnchor) || !next.includes(resultAnchor)) {
    throw new Error('GoogleProvider.java no longer matches the Drive login patch')
  }
  next = next.replace(scopeAnchor, scopePatch).replace(resultAnchor, resultPatch)
}

const pickerScopeAnchor = `        } catch (JSONException e) {
            call.reject("Error parsing forceRefreshToken option: " + e.getMessage());
            return;
        }
        // AuthorizationClient rejects the short names email/profile. Use the scope URIs only.
        GoogleProvider.this.scopes = new String[] {
            "openid",
            "https://www.googleapis.com/auth/userinfo.email",
            "https://www.googleapis.com/auth/userinfo.profile",
            "https://www.googleapis.com/auth/drive.file"
        };`

const pickerScopePatch = `        } catch (JSONException e) {
            call.reject("Error parsing forceRefreshToken option: " + e.getMessage());
            return;
        }
        boolean openDrivePicker = false;
        String pickerMimeTypes = "";
        try {
            openDrivePicker = options != null && options.has("picker") && options.getBoolean("picker");
            if (options != null && options.has("mimeTypes")) {
                pickerMimeTypes = options.optString("mimeTypes", "");
            }
        } catch (JSONException e) {
            call.reject("Error parsing picker option: " + e.getMessage());
            return;
        }
        if (openDrivePicker) {
            // The Drive picker allows only drive.file, and it cannot be combined with profile scopes.
            GoogleProvider.this.scopes = new String[] { "https://www.googleapis.com/auth/drive.file" };
            GoogleProvider.this.drivePickerMimeTypes = pickerMimeTypes == null ? "" : pickerMimeTypes;
        } else {
            GoogleProvider.this.drivePickerMimeTypes = null;
            // AuthorizationClient rejects the short names email/profile. Use the scope URIs only.
            GoogleProvider.this.scopes = new String[] {
                "openid",
                "https://www.googleapis.com/auth/userinfo.email",
                "https://www.googleapis.com/auth/userinfo.profile",
                "https://www.googleapis.com/auth/drive.file"
            };
        }`

const pickerRequestAnchor = `            AuthorizationRequest.Builder authorizationRequestBuilder = AuthorizationRequest.builder().setRequestedScopes(scopes);
            // .requestOfflineAccess(this.clientId)

            if (GoogleProvider.this.mode == GoogleProviderLoginType.OFFLINE) {
                authorizationRequestBuilder = authorizationRequestBuilder.requestOfflineAccess(this.clientId, forceRefreshToken);
            }`

const pickerRequestPatch = `            AuthorizationRequest.Builder authorizationRequestBuilder = AuthorizationRequest.builder().setRequestedScopes(scopes);
            // .requestOfflineAccess(this.clientId)

            String pickerMimeTypes = GoogleProvider.this.drivePickerMimeTypes;
            GoogleProvider.this.drivePickerMimeTypes = null;
            if (pickerMimeTypes != null) {
                // Drive picker must be drive.file alone. The picker UI is part of this consent.
                authorizationRequestBuilder = authorizationRequestBuilder
                    .requestOfflineAccess(this.clientId)
                    .setOptOutIncludingGrantedScopes(true)
                    .setPrompt(AuthorizationRequest.Prompt.CONSENT)
                    .addResourceParameter(AuthorizationRequest.ResourceParameter.PICKER_OAUTH_TRIGGER, "true")
                    .addResourceParameter(AuthorizationRequest.ResourceParameter.PICKER_ALLOW_MULTIPLE, "true");
                if (!pickerMimeTypes.isEmpty()) {
                    authorizationRequestBuilder = authorizationRequestBuilder.addResourceParameter(
                        AuthorizationRequest.ResourceParameter.PICKER_MIMETYPES,
                        pickerMimeTypes
                    );
                }
            } else if (GoogleProvider.this.mode == GoogleProviderLoginType.OFFLINE) {
                authorizationRequestBuilder = authorizationRequestBuilder.requestOfflineAccess(this.clientId, forceRefreshToken);
            }`

const pickerResultAnchor = `                        JSObject response = new JSObject();
                        response.put("provider", "google");
                        JSObject resultObj = new JSObject();
                        resultObj.put("responseType", "offline");
                        resultObj.put("serverAuthCode", authResult.getServerAuthCode());
                        response.put("result", resultObj);`

const pickerResultPatch = `                        JSObject response = new JSObject();
                        response.put("provider", "google");
                        JSObject resultObj = new JSObject();
                        resultObj.put("responseType", "offline");
                        resultObj.put("serverAuthCode", authResult.getServerAuthCode());
                        Bundle tokenParams = authResult.getTokenResponseParams();
                        if (tokenParams != null) {
                            String pickedFileIds = tokenParams.getString("picked_file_ids");
                            if (pickedFileIds != null) {
                                resultObj.put("pickedFileIds", pickedFileIds);
                            }
                        }
                        response.put("result", resultObj);`

if (!next.includes('import android.os.Bundle;')) {
  next = next.replace('import android.os.Build;\n', 'import android.os.Build;\nimport android.os.Bundle;\n')
}
if (!next.includes('drivePickerMimeTypes')) {
  next = next.replace(
    '    private String[] scopes;\n',
    '    private String[] scopes;\n    /** Set only for a Drive picker login. Null keeps the normal authorization request. */\n    private String drivePickerMimeTypes;\n',
  )
}
if (next.includes(pickerScopeAnchor)) {
  next = next.replace(pickerScopeAnchor, pickerScopePatch)
}
if (next.includes(pickerRequestAnchor)) {
  next = next.replace(pickerRequestAnchor, pickerRequestPatch)
}
if (next.includes(pickerResultAnchor)) {
  next = next.replace(pickerResultAnchor, pickerResultPatch)
}
if (!next.includes('drivePickerMimeTypes') || !next.includes('PICKER_OAUTH_TRIGGER')) {
  throw new Error('GoogleProvider.java no longer matches the Drive picker patch')
}
if (next !== source) {
  writeFileSync(file, next)
}

const gradleSource = readFileSync(gradleFile, 'utf8')
const gradleNext = gradleSource.replaceAll(
  'com.google.android.gms:play-services-auth:21.4.0',
  'com.google.android.gms:play-services-auth:22.0.0',
)
if (gradleNext !== gradleSource) {
  writeFileSync(gradleFile, gradleNext)
}
