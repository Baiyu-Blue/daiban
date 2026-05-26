// ---- 常量 ----
const STATUS_LABELS = { 'todo': '待办', 'in-progress': '进行中', 'done': '已完成' };
const STATUS_ICONS  = { 'todo': '', 'in-progress': '&equiv;', 'done': '&#10003;' };
const STATUS_NEXT   = { 'todo': 'in-progress', 'in-progress': 'done', 'done': 'todo' };
const PRIORITY_LABELS = { 'normal': '普通', 'urgent': '紧急', 'critical': '非常紧急' };
const PRIORITY_NEXT = { 'normal': 'urgent', 'urgent': 'critical', 'critical': 'normal' };
const PRIORITY_ORDER = { 'critical': 0, 'urgent': 1, 'normal': 2 };
const STATUS_ORDER   = { 'todo': 0, 'in-progress': 1, 'done': 2 };

// ---- 日期工具 ----
function dateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
function formatWeekday(date) {
  return ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][date.getDay()];
}
function formatDateFull(date) {
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}
function formatCarryOverDate(dateStr) {
  const parts = dateStr.split('-');
  return `${parseInt(parts[1])}月${parseInt(parts[2])}日`;
}

// ---- 状态 ----
let currentDate = new Date();
let tasks = [];
let selectedPriority = 'normal';

// ---- DOM refs ----
const taskList = document.getElementById('taskList');
const emptyState = document.getElementById('emptyState');
const addInput = document.getElementById('addInput');
const btnAdd = document.getElementById('btnAdd');
const btnPrev = document.getElementById('btnPrev');
const btnNext = document.getElementById('btnNext');
const btnToday = document.getElementById('btnToday');
const weekdayEl = document.getElementById('weekday');
const dateFullEl = document.getElementById('dateFull');
const taskSummary = document.getElementById('taskSummary');
const priorityBtns = document.querySelectorAll('.priority-btn');

// ---- 更新头部 ----
function updateHeader() {
  const key = dateKey(currentDate);
  weekdayEl.textContent = formatWeekday(currentDate);
  dateFullEl.textContent = formatDateFull(currentDate);
  btnToday.style.opacity = key === dateKey(new Date()) ? '0.4' : '1';
}

function updateSummary() {
  if (tasks.length === 0) {
    taskSummary.textContent = '';
    return;
  }
  const td = tasks.filter(t => !t.status || t.status === 'todo').length;
  const ip = tasks.filter(t => t.status === 'in-progress').length;
  const dn = tasks.filter(t => t.status === 'done').length;
  taskSummary.textContent = `共 ${tasks.length} 项 — 待办 ${td} · 进行中 ${ip} · 已完成 ${dn}`;
}

// ---- 保存辅助 ----
function save(todo) {
  const copy = { ...todo };
  delete copy._carryFrom;
  window.todoAPI.saveTodo(dateKey(currentDate), copy);
}

// ---- 创建一个任务卡片（绑定所有事件，不依赖全局刷新） ----
function createCard(todo) {
  const status = todo.status || 'todo';
  const priority = todo.priority || 'normal';
  const hasNote = todo.notes && todo.notes.trim().length > 0;

  const card = document.createElement('div');
  card.className = `task-card priority-${priority} status-${status}`;
  card.dataset.id = todo.id;
  card.innerHTML = `
    <div class="task-row">
      <div class="status-icon ${status}" title="${STATUS_LABELS[status]}">${STATUS_ICONS[status]}</div>
      <span class="priority-badge ${priority}">${PRIORITY_LABELS[priority]}</span>
      <span class="task-title">${escapeHtml(todo.title)}</span>
      <div class="task-actions">
        <button class="task-btn edit-title" title="编辑标题">&#9998;</button>
        <button class="task-btn note-toggle${hasNote ? ' has-note' : ''}" title="备注">&#128221;</button>
        <button class="task-btn delete" title="删除">&#10005;</button>
      </div>
    </div>
    ${todo._carryFrom ? `<div class="carry-over-tag">${formatCarryOverDate(todo._carryFrom)}创建</div>` : ''}
    <div class="task-notes">
      <textarea placeholder="添加备注...">${escapeHtml(todo.notes || '')}</textarea>
    </div>
  `;

  // === 状态切换 ===
  const icon = card.querySelector('.status-icon');
  let titleEl = card.querySelector('.task-title');

  function cycleStatus() {
    const ns = STATUS_NEXT[todo.status || 'todo'];
    todo.status = ns;
    // 更新 DOM
    icon.className = `status-icon ${ns}`;
    icon.title = STATUS_LABELS[ns];
    icon.innerHTML = STATUS_ICONS[ns];
    card.classList.remove('status-todo', 'status-in-progress', 'status-done');
    card.classList.add(`status-${ns}`);
    if (ns === 'done') {
      titleEl.style.textDecoration = 'line-through';
      titleEl.style.color = 'var(--muted)';
      card.style.opacity = '0.55';
    } else {
      titleEl.style.textDecoration = '';
      titleEl.style.color = '';
      card.style.opacity = '';
    }
    updateSummary();
    save(todo);
  }

  icon.addEventListener('click', (e) => { e.stopPropagation(); cycleStatus(); });
  titleEl.addEventListener('click', (e) => { e.stopPropagation(); cycleStatus(); });

  // === 优先级切换 ===
  const badge = card.querySelector('.priority-badge');
  badge.addEventListener('click', (e) => {
    e.stopPropagation();
    const np = PRIORITY_NEXT[todo.priority || 'normal'];
    todo.priority = np;
    badge.className = `priority-badge ${np}`;
    badge.textContent = PRIORITY_LABELS[np];
    card.classList.remove('priority-normal', 'priority-urgent', 'priority-critical');
    card.classList.add(`priority-${np}`);
    save(todo);
    // 重排序
    sortCards();
  });

  // === 编辑标题 ===
  const editBtn = card.querySelector('.edit-title');
  editBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const input = document.createElement('input');
    input.type = 'text';
    input.value = todo.title;
    input.className = 'edit-title-input';
    input.maxLength = 200;
    titleEl.replaceWith(input);
    input.focus();
    input.select();

    function commit() {
      const val = input.value.trim();
      const newTitle = val || todo.title;
      todo.title = newTitle;
      const span = document.createElement('span');
      span.className = 'task-title';
      span.textContent = newTitle;
      if (todo.status === 'done') {
        span.style.textDecoration = 'line-through';
        span.style.color = 'var(--muted)';
      }
      span.addEventListener('click', (ev) => { ev.stopPropagation(); cycleStatus(); });
      input.replaceWith(span);
      titleEl = span;
      save(todo);
    }

    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { input.blur(); }
      if (ev.key === 'Escape') { input.value = todo.title; input.blur(); }
    });
  });

  // === 备注展开 ===
  const noteToggle = card.querySelector('.note-toggle');
  const notesDiv = card.querySelector('.task-notes');
  noteToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    notesDiv.classList.toggle('open');
    if (notesDiv.classList.contains('open')) {
      notesDiv.querySelector('textarea').focus();
    }
  });

  // === 备注保存（输入时实时保存） ===
  const textarea = card.querySelector('textarea');
  let saveTimer;
  textarea.addEventListener('input', () => {
    todo.notes = textarea.value;
    const has = todo.notes.trim().length > 0;
    noteToggle.classList.toggle('has-note', has);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => save(todo), 300);
  });
  textarea.addEventListener('blur', () => {
    clearTimeout(saveTimer);
    todo.notes = textarea.value.trim();
    const has = todo.notes.trim().length > 0;
    noteToggle.classList.toggle('has-note', has);
    save(todo);
  });

  // === 删除 ===
  card.querySelector('.delete').addEventListener('click', (e) => {
    e.stopPropagation();
    if (confirm(`确定要删除「${todo.title}」吗？`)) {
      card.style.transition = 'all 0.15s';
      card.style.opacity = '0';
      card.style.transform = 'scale(0.9)';
      setTimeout(() => {
        card.remove();
        tasks = tasks.filter(t => t.id !== todo.id);
        if (tasks.length === 0) emptyState.style.display = 'block';
        updateSummary();
        window.todoAPI.deleteTodo(dateKey(currentDate), todo.id);
      }, 150);
    }
  });

  return card;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ---- 排序卡片 DOM ----
function sortCards() {
  const cards = [...taskList.querySelectorAll('.task-card')];
  cards.sort((a, b) => {
    const idA = a.dataset.id;
    const idB = b.dataset.id;
    const tA = tasks.find(t => t.id === idA);
    const tB = tasks.find(t => t.id === idB);
    const p = PRIORITY_ORDER[tA.priority || 'normal'] - PRIORITY_ORDER[tB.priority || 'normal'];
    if (p !== 0) return p;
    return STATUS_ORDER[tA.status || 'todo'] - STATUS_ORDER[tB.status || 'todo'];
  });
  cards.forEach(c => taskList.appendChild(c));
}

// ---- 全量渲染（仅初次加载和日期切换） ----
function fullRender() {
  taskList.querySelectorAll('.task-card').forEach(c => c.remove());
  updateHeader();

  if (tasks.length === 0) {
    emptyState.style.display = 'block';
    taskSummary.textContent = '';
    return;
  }

  emptyState.style.display = 'none';
  updateSummary();

  const sorted = [...tasks].sort((a, b) => {
    const p = PRIORITY_ORDER[a.priority || 'normal'] - PRIORITY_ORDER[b.priority || 'normal'];
    if (p !== 0) return p;
    return STATUS_ORDER[a.status || 'todo'] - STATUS_ORDER[b.status || 'todo'];
  });

  sorted.forEach(todo => {
    taskList.appendChild(createCard(todo));
  });
}

async function loadCurrentDate() {
  tasks = await window.todoAPI.loadTodos(dateKey(currentDate));
  fullRender();
}

// ---- 优先级选择栏 ----
priorityBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    priorityBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    selectedPriority = btn.dataset.priority;
  });
});

// ---- 日期切换 ----
btnPrev.addEventListener('click', () => { currentDate.setDate(currentDate.getDate() - 1); loadCurrentDate(); });
btnNext.addEventListener('click', () => { currentDate.setDate(currentDate.getDate() + 1); loadCurrentDate(); });
btnToday.addEventListener('click', () => { currentDate = new Date(); loadCurrentDate(); });

// ---- 添加任务 ----
async function addTask() {
  const title = addInput.value.trim();
  if (!title) return;
  const todo = {
    id: String(Date.now()),
    title,
    status: 'todo',
    priority: selectedPriority,
    notes: '',
    createdAt: new Date().toISOString(),
  };
  await window.todoAPI.saveTodo(dateKey(currentDate), todo);
  tasks.push(todo);
  addInput.value = '';
  if (tasks.length === 1) emptyState.style.display = 'none';
  const card = createCard(todo);
  taskList.appendChild(card);
  sortCards();
  updateSummary();
}

btnAdd.addEventListener('click', addTask);
addInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') addTask(); });

// ---- 贴边隐藏 ----
document.body.addEventListener('mouseleave', () => { window.todoAPI.requestDock(); });

// ---- 初始化 ----
loadCurrentDate();
