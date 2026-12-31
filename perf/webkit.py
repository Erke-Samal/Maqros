# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under section 7: see NOTICE
# opens pages in WebKitGTK, the engine Tauri uses on Linux. no window appears, so there is no video card either.
# stdin: [{ "url": ..., "js": ... }], stdout: one line of json for every page
import json, sys
import gi
gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2

jobs = json.load(sys.stdin)
window = Gtk.OffscreenWindow()
window.set_default_size(1280, 860)
view = WebKit2.WebView.new_with_context(WebKit2.WebContext.new_ephemeral())
view.get_settings().set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.NEVER)
window.add(view)
window.show_all()

def load():
    if not jobs:
        return Gtk.main_quit()
    view.load_uri(jobs[0]["url"])

def answered(_view, result):
    try:
        print(view.call_async_javascript_function_finish(result).to_string(), flush=True)
    except GLib.Error as err:
        print(json.dumps({"error": err.message}), flush=True)
    jobs.pop(0)
    load()

def changed(_view, event):
    if event == WebKit2.LoadEvent.FINISHED:
        view.call_async_javascript_function(jobs[0]["js"], -1, None, None, None, None, answered)

view.connect("load-changed", changed)
load()
Gtk.main()
