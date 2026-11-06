'use strict';

import { net } from "electron";
import { pathToFileURL } from "node:url";
import { stat } from 'fs/promises'
import path from 'path'
import { app, protocol, session } from "electron";
// const fs = require('fs');
// const path = require('path');
// const { promisify } = require('util');
// const electron = require('electron');
// const stat = promisify(fs.stat);

// See https://cs.chromium.org/chromium/src/net/base/net_error_list.h
const FILE_NOT_FOUND = -6;

const getPath = async (path_: any, file?: any): Promise<string> => {
	try {
		const result = await stat(path_);

		if (result.isFile()) {
			return path_;
		}

		if (result.isDirectory()) {
			return getPath(path.join(path_, `${file}.html`));
		}
	} catch (_) {
		return null;
	}
};

export const serve = (options: any) => {
	options = Object.assign({
		isCorsEnabled: true,
		scheme: 'app',
		hostname: '-',
		file: 'index'
	}, options);

	if (!options.directory) {
		throw new Error('The `directory` option is required');
	}

	options.directory = path.resolve(app.getAppPath(), options.directory);
	const requestHandler = async (req: Request) => {
		const { host, pathname } = new URL(req.url)

		const indexPath = path.join(options.directory, `${options.file}.html`);
		const filePath = path.join(options.directory, decodeURIComponent(pathname));
		const resolvedPath = await getPath(filePath, options.file);
		const fileExtension = path.extname(filePath);

		if (resolvedPath || !fileExtension || fileExtension === '.html' || fileExtension === '.asar') {
			const url = resolvedPath ? pathToFileURL(resolvedPath).toString() : pathToFileURL(indexPath).toString()
			return net.fetch(url)
		}

		return new Response('bad', {
			status: 400,
			headers: { 'content-type': 'text/html' }
		})
	}
	const handler = async (request: any, callback: any) => {
		const indexPath = path.join(options.directory, `${options.file}.html`);
		const filePath = path.join(options.directory, decodeURIComponent(new URL(request.url).pathname));
		const resolvedPath = await getPath(filePath, options.file);
		const fileExtension = path.extname(filePath);

		if (resolvedPath || !fileExtension || fileExtension === '.html' || fileExtension === '.asar') {
			callback({
				path: resolvedPath || indexPath
			});
		} else {
			callback({ error: FILE_NOT_FOUND });
		}
	};

	protocol.registerSchemesAsPrivileged([
		{
			scheme: options.scheme,
			privileges: {
				standard: true,
				secure: true,
				stream: true,
				allowServiceWorkers: true,
				supportFetchAPI: true,
				corsEnabled: options.isCorsEnabled
			}
		}
	]);

	app.on('ready', () => {
		const s = options.partition ?
			session.fromPartition(options.partition) :
			session.defaultSession;
		s.protocol.handle(options.scheme, requestHandler);
		// session.protocol.registerFileProtocol(options.scheme, handler);
	});

	const origin = `${options.scheme}://${options.hostname}`;
	const load = async (window_: any, searchParameters?: any) => {
		const queryString = searchParameters ? '?' + new URLSearchParams(searchParameters).toString() : '';
		await window_.loadURL(`${origin}${queryString}`);
	};
	return Object.assign(load, { origin });
};
