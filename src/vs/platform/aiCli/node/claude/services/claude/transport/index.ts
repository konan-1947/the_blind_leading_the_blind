/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Unified exports of the Transport module
 *
 * Contains:
 * - AsyncStream: async stream abstraction
 * - BaseTransport/ITransport: transport-layer interface
 * - VSCodeTransport: VS Code WebView transport
 */

export { AsyncStream } from './AsyncStream.js';
export { type ITransport, BaseTransport } from './BaseTransport.js';
export { VSCodeTransport } from './VSCodeTransport.js';
