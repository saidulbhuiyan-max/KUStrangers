const $ = id => document.getElementById(id);
const socket = io();
let gender, hall, joined = false, typingTimer;

function pick(boxId, set) {
  $(boxId).addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    [...$(boxId).children].forEach(x => x.classList.toggle('selected', x === b));
    set(b.dataset.v);
    check();
  });
}
const check = () => { $('start').disabled = !(gender && hall && $('adult').checked); };
pick('genders', v => gender = v);
pick('halls', v => hall = v);
$('adult').onchange = check;
$('privacyBtn').onclick = () => $('privacy').showModal();

function add(text, cls) {
  const el = document.createElement('div');
  el.className = cls;
  el.textContent = text;   // HTML inject hobe na
  $('log').append(el);
  $('log').scrollTop = $('log').scrollHeight;
}
function state(status, active) {
  $('status').textContent = status;
  ['green', 'red', 'end', 'text'].forEach(id => $(id).disabled = !active);
  $('form').querySelector('button').disabled = !active;
}
const join = () => socket.emit('join', { gender, hall, adult: $('adult').checked });
function find() {
  $('log').replaceChildren();
  socket.emit('find');
}

$('start').onclick = () => {
  joined = true;
  $('entry').hidden = true;
  $('chat').hidden = false;
  state('Searching...', false);
  join();
};
$('next').onclick = find;
$('end').onclick = () => {
  socket.emit('end');
  wipe();
  state('Chat ended', false);
  add('Apni chat end korechen. "Find New" chapun.', 'sys');
};
$('green').onclick = () => { socket.emit('flag', 'green'); $('green').disabled = $('red').disabled = true; };
$('red').onclick = () => { if (confirm('Red flag diye report korben? Chat bondho hobe.')) socket.emit('flag', 'red'); };
$('form').onsubmit = e => {
  e.preventDefault();
  const t = $('text').value.trim();
  if (t) socket.emit('message', t);
  $('text').value = '';
};
$('text').oninput = () => socket.emit('typing');

socket.on('online', n => $('online').textContent = n);
socket.on('waiting', () => {
  $('log').replaceChildren();
  state('Searching...', false);
  add('Arekjon er jonno opekkha kora hocche...', 'sys');
});
socket.on('matched', () => {
  $('log').replaceChildren();
  state('Connected', true);
  add('Someone is here! Say hi to start the conversation.', 'sys');
});
socket.on('message', m => add(m.text, m.mine ? 'msg mine' : 'msg'));
socket.on('notice', t => add(t, 'sys'));
socket.on('typing', () => {
  $('status').textContent = 'Typing...';
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => { if (!$('text').disabled) $('status').textContent = 'Connected'; }, 1200);
});
socket.on('partner_left', () => { wipe(); state('Stranger disconnected', false); add('Stranger chole geche.', 'sys'); });
socket.on('reported', () => { wipe(); state('Reported', false); add('Report kora hoyeche. "Find New" chapun.', 'sys'); });
socket.on('disconnect', () => { if (joined) { wipe(); state('Connection lost', false); add('Connection chole geche.', 'sys'); } });
socket.on('connect', () => { if (joined) join(); });
socket.on('connect_error', e => {
  if (e.message === 'banned') alert('Report er karone apni kichukkhon block.');
});

// Chat shesh hole screen theke shob muche jay
function wipe() { $('log').replaceChildren(); $('text').value = ''; }

// Screenshot puro atkano jay na; egula shudhu kothin kore
const hide = on => document.body.classList.toggle('hidden-chat', on);
window.addEventListener('blur', () => hide(true));
window.addEventListener('focus', () => hide(false));
document.addEventListener('visibilitychange', () => hide(document.hidden));
['copy', 'cut', 'contextmenu', 'dragstart'].forEach(ev =>
  $('log').addEventListener(ev, e => e.preventDefault()));
