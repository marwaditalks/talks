const API_URL = 'https://talks-api.talkwithme.workers.dev';

function getToken() {
  return localStorage.getItem('talks_jwt');
}

function setToken(token, uid) {
  localStorage.setItem('talks_jwt', token);
  localStorage.setItem('talks_uid', uid);
}

function logout() {
  localStorage.removeItem('talks_jwt');
  localStorage.removeItem('talks_uid');
  window.location.href = 'index.html';
}

function requireAuth() {
  if (!getToken()) {
    window.location.href = 'login.html';
  }
}

async function apiCall(endpoint, method = 'GET', body = null) {
  const headers = {
    'Content-Type': 'application/json'
  };
  const token = getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const config = { method, headers };
  if (body) {
    config.body = JSON.stringify(body);
  }

  const res = await fetch(`${API_URL}${endpoint}`, config);
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 401) {
      logout();
    }
    throw new Error(data.error || 'API Error');
  }
  return data;
}

function showError(msg) {
  const el = document.getElementById('error-msg');
  if (el) {
    el.textContent = msg;
    el.className = 'alert error';
  } else {
    alert(msg);
  }
}

function timeAgo(dateInput) {
  const past = new Date(dateInput);
  const ms = Date.now() - past.getTime();
  const mins = Math.floor(ms/60000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins/60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours/24)}d ago`;
}

function getCountdown(expiresStr) {
  const diff = new Date(expiresStr).getTime() - Date.now();
  if (diff <= 0) return 'expired';
  const hrs = Math.floor(diff / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  return `${hrs}h ${mins}m`;
}
