// Tells the dashboard it runs as the Mac app and gives it the board's serial lines.
const { contextBridge, ipcRenderer } = require('electron');

function listen(channel, cb) {
  const fn = (e, data) => cb(data);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
}

contextBridge.exposeInMainWorld('harmonyApp', {
  isApp: true,
  platform: process.platform, // 'darwin' or 'win32'
  serial: {
    want: on => ipcRenderer.send('serial:want', !!on), // true: find and hold the board; false: release it
    status: () => ipcRenderer.invoke('serial:status'),
    onStatus: cb => listen('serial:status', cb),       // {state: off|none|connecting|open|busy|error|lost, path, message}
    onLine: cb => listen('serial:line', cb)            // one text line from the board (sketch 09 JSON)
  },
  // Microphone: ask() -> 'granted' | 'denied' | 'restricted' (asks macOS the first time); openSettings() opens the Microphone privacy page.
  mic: { ask: () => ipcRenderer.invoke('mic:ask'), openSettings: () => ipcRenderer.invoke('mic:settings') },
  // Family alerts go out from the main process, so browser CORS rules never block them.
  net: {
    post: (url, body, contentType) => ipcRenderer.invoke('net:post', { url, body, contentType }),
    // ElevenLabs voice and speech-to-text: {path, key, method, json | wav + fields} -> {status, bytes | text}
    eleven: req => ipcRenderer.invoke('net:eleven', req)
  }
});
