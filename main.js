const { app, BrowserWindow, ipcMain, screen, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'todos.json');

const EDGE_THRESHOLD = 25;
const TAB_VISIBLE = 10;

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, '{}', 'utf-8');
  }
}

function readData() {
  ensureDataFile();
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function writeData(data) {
  ensureDataFile();
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

// 查找任务所在日期，同时清理重复
function findAndDedup(data, id) {
  let found = null;
  for (const d of Object.keys(data)) {
    if (!data[d]) continue;
    const idx = data[d].findIndex(t => t.id === id);
    if (idx >= 0) {
      if (found) {
        // 重复：删除此项
        data[d].splice(idx, 1);
        if (data[d].length === 0) delete data[d];
      } else {
        found = d;
      }
    }
  }
  return found;
}

// ---- 贴边隐藏 ----
let isDocked = false;
let dockedEdge = null;
let dockedBounds = null;
let moveTimer = null;
let dockPollTimer = null;
let dockCooldown = false;
let win = null;

function getDisplayBounds(bounds) {
  const d = screen.getDisplayMatching(bounds || win.getBounds());
  return d.workArea;
}

function dock() {
  if (isDocked || dockCooldown || !win) return;
  const bounds = win.getBounds();
  const wa = getDisplayBounds(bounds);

  const distLeft = bounds.x - wa.x;
  const distRight = wa.x + wa.width - (bounds.x + bounds.width);
  const distTop = bounds.y - wa.y;
  const minDist = Math.min(distLeft, distRight, distTop);

  if (minDist > EDGE_THRESHOLD) return;

  isDocked = true;
  dockedBounds = { ...bounds };

  if (minDist === distLeft) {
    dockedEdge = 'left';
    win.setBounds({ x: wa.x - bounds.width + TAB_VISIBLE, y: bounds.y, width: bounds.width, height: bounds.height });
  } else if (minDist === distRight) {
    dockedEdge = 'right';
    win.setBounds({ x: wa.x + wa.width - TAB_VISIBLE, y: bounds.y, width: bounds.width, height: bounds.height });
  } else {
    dockedEdge = 'top';
    win.setBounds({ x: bounds.x, y: wa.y - bounds.height + TAB_VISIBLE, width: bounds.width, height: bounds.height });
  }

  win.setAlwaysOnTop(true, 'floating');
  startDockPoll();
  win.webContents.send('dock-state-changed', true);
}

function undock() {
  if (!isDocked || !win) return;
  stopDockPoll();
  isDocked = false;
  dockedEdge = null;

  if (dockedBounds) {
    win.setBounds(dockedBounds);
    dockedBounds = null;
  }

  win.setAlwaysOnTop(false);
  win.webContents.send('dock-state-changed', false);

  dockCooldown = true;
  setTimeout(() => { dockCooldown = false; }, 800);
}

function startDockPoll() {
  stopDockPoll();
  dockPollTimer = setInterval(() => {
    if (!isDocked || !win) return;
    const p = screen.getCursorScreenPoint();
    const b = win.getBounds();
    const expand = 15;
    if (
      p.x >= b.x - expand && p.x <= b.x + b.width + expand &&
      p.y >= b.y - expand && p.y <= b.y + b.height + expand
    ) {
      undock();
    }
  }, 300);
}

function stopDockPoll() {
  if (dockPollTimer) { clearInterval(dockPollTimer); dockPollTimer = null; }
}

function onWindowMove() {
  if (isDocked) return;
  if (moveTimer) clearTimeout(moveTimer);
  moveTimer = setTimeout(() => dock(), 400);
}

// ---- 创建窗口 ----
function createWindow() {
  win = new BrowserWindow({
    width: 400,
    height: 680,
    minWidth: 320,
    minHeight: 420,
    title: '待办事项',
    frame: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('move', onWindowMove);
  win.on('closed', () => { stopDockPoll(); win = null; });
}

// ---- IPC ----
ipcMain.handle('load-todos', (_event, date) => {
  const data = readData();
  const own = data[date] || [];
  const ownIds = new Set(own.map(t => t.id));

  const today = new Date().toISOString().slice(0, 10);
  if (date > today) return own;

  const carryOver = [];
  const dates = Object.keys(data).sort();
  for (const d of dates) {
    if (d >= date) break;
    const tasks = data[d] || [];
    for (const t of tasks) {
      if (!ownIds.has(t.id) && t.status !== 'done') {
        carryOver.push({ ...t, _carryFrom: d });
        ownIds.add(t.id);
      }
    }
  }

  return [...carryOver, ...own];
});

ipcMain.handle('save-todo', (_event, _date, todo) => {
  const data = readData();
  // 优先使用 _carryFrom 定位，其次全量查找并去重
  const targetDate = todo._carryFrom || findAndDedup(data, todo.id) || _date;
  if (!data[targetDate]) data[targetDate] = [];
  const clean = { ...todo };
  delete clean._carryFrom;
  const idx = data[targetDate].findIndex(t => t.id === todo.id);
  if (idx >= 0) {
    data[targetDate][idx] = clean;
  } else {
    data[targetDate].push(clean);
  }
  writeData(data);
  return data[targetDate];
});

ipcMain.handle('delete-todo', (_event, _date, id) => {
  const data = readData();
  // 从所有日期中删除（含重复项）
  for (const d of Object.keys(data)) {
    if (!data[d]) continue;
    data[d] = data[d].filter(t => t.id !== id);
    if (data[d].length === 0) delete data[d];
  }
  writeData(data);
  return true;
});

ipcMain.handle('cycle-status', (_event, _date, id) => {
  const data = readData();
  const target = findAndDedup(data, id);
  if (target && data[target]) {
    const todo = data[target].find(t => t.id === id);
    if (todo) {
      const next = { 'todo': 'in-progress', 'in-progress': 'done', 'done': 'todo' };
      todo.status = next[todo.status || 'todo'] || 'todo';
      delete todo.completed;
      writeData(data);
      return todo.status;
    }
  }
  return null;
});

// ---- 菜单 ----
const menuTemplate = [
  {
    label: '文件',
    submenu: [
      { label: '退出', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
    ],
  },
  {
    label: '编辑',
    submenu: [
      { label: '撤销', accelerator: 'CmdOrCtrl+Z', role: 'undo' },
      { label: '重做', accelerator: 'Shift+CmdOrCtrl+Z', role: 'redo' },
      { type: 'separator' },
      { label: '剪切', accelerator: 'CmdOrCtrl+X', role: 'cut' },
      { label: '复制', accelerator: 'CmdOrCtrl+C', role: 'copy' },
      { label: '粘贴', accelerator: 'CmdOrCtrl+V', role: 'paste' },
      { label: '全选', accelerator: 'CmdOrCtrl+A', role: 'selectAll' },
    ],
  },
  {
    label: '视图',
    submenu: [
      { label: '重新加载', accelerator: 'CmdOrCtrl+R', role: 'reload' },
      { label: '开发者工具', accelerator: 'F12', role: 'toggleDevTools' },
    ],
  },
];

app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
  createWindow();
});

app.on('window-all-closed', () => {
  stopDockPoll();
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
