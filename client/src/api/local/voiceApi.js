// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// voices that are downloaded once and then speak without internet
import { ask } from './client.js';

// [{ id, lang, name, license, bytes, has, got }], got = so many bytes are here while it is downloaded. a phone has none
export const getVoices = () => ask('voices');
export const downloadVoice = (id) => ask('download_voice', { id }); // comes back at the end. false = cancelled
export const cancelVoice = () => ask('cancel_voice');
export const deleteVoice = (id) => ask('delete_voice', { id });
