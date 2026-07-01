// Minimal file-backed JSON store. No native modules -> deploys anywhere Node runs.
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const MESSAGES_FILE = path.join(DATA_DIR, 'messages.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, '[]');
if (!fs.existsSync(MESSAGES_FILE)) fs.writeFileSync(MESSAGES_FILE, '[]');

function readJSON(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { return []; }
}
function writeJSON(file, data) {
  // atomic-ish write: write tmp then rename
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

// ---- users ----
function getUsers() { return readJSON(USERS_FILE); }
function findUserByUsername(username) {
  return getUsers().find(u => u.username.toLowerCase() === username.toLowerCase());
}
function createUser(user) {
  const users = getUsers();
  users.push(user);
  writeJSON(USERS_FILE, users);
  return user;
}
function updateUser(updatedUser) {
  const users = getUsers();
  const idx = users.findIndex(u => u.username.toLowerCase() === updatedUser.username.toLowerCase());
  if (idx === -1) return null;
  users[idx] = updatedUser;
  writeJSON(USERS_FILE, users);
  return updatedUser;
}

// ---- messages ----
// A "room" id is derived from the two usernames sorted+joined, e.g. "alice__bob"
function roomIdFor(userA, userB) {
  return [userA, userB].map(u => u.toLowerCase()).sort().join('__');
}
function getMessages(roomId) {
  return readJSON(MESSAGES_FILE).filter(m => m.roomId === roomId);
}
function addMessage(msg) {
  const messages = readJSON(MESSAGES_FILE);
  messages.push(msg);
  // keep file from growing unbounded in a demo deployment
  const trimmed = messages.length > 5000 ? messages.slice(messages.length - 5000) : messages;
  writeJSON(MESSAGES_FILE, trimmed);
  return msg;
}

module.exports = {
  getUsers, findUserByUsername, createUser, updateUser,
  roomIdFor, getMessages, addMessage
};
