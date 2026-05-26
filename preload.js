const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('todoAPI', {
  loadTodos: (date) => ipcRenderer.invoke('load-todos', date),
  saveTodo: (date, todo) => ipcRenderer.invoke('save-todo', date, todo),
  deleteTodo: (date, id) => ipcRenderer.invoke('delete-todo', date, id),
  cycleStatus: (date, id) => ipcRenderer.invoke('cycle-status', date, id),
  requestDock: () => ipcRenderer.invoke('request-dock'),
  onDockStateChanged: (cb) => ipcRenderer.on('dock-state-changed', (_e, state) => cb(state)),
});
