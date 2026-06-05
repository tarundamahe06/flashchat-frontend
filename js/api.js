
// ─────────────────────────────────────────────
// API Configuration
// ─────────────────────────────────────────────

// const API_BASE = "http://127.0.0.1:8000/api";
// const WS_BASE = "ws://127.0.0.1:8000";

const API_BASE = "https://web-production-01289.up.railway.app/api";
const WS_BASE = "wss://web-production-01289.up.railway.app";




// ─────────────────────────────────────────────
// Token Management
// ─────────────────────────────────────────────

const Auth = {
    getAccess: () => localStorage.getItem("access_token"),
    getRefresh: () => localStorage.getItem("refresh_token"),
    getUser: () => JSON.parse(localStorage.getItem("user") || "null"),

    setTokens: (access, refresh) => {
        localStorage.setItem("access_token", access);
        localStorage.setItem("refresh_token", refresh);
    },

    setUser: (user) => {
        localStorage.setItem("user", JSON.stringify(user));
    },

    clear: () => {
        localStorage.removeItem("access_token");
        localStorage.removeItem("refresh_token");
        localStorage.removeItem("user");
    },

    isLoggedIn: () => !!localStorage.getItem("access_token"),
};

// ─────────────────────────────────────────────
// Core Request Handler
// ─────────────────────────────────────────────

async function request(method, endpoint, body = null, auth = true) {
    const headers = { "Content-Type": "application/json" };

    if (auth) {
        const token = Auth.getAccess();
        if (token) headers["Authorization"] = `Bearer ${token}`;
    }

    const options = { method, headers };
    if (body) options.body = JSON.stringify(body);

    let response = await fetch(`${API_BASE}${endpoint}`, options);

    // Try to refresh token if 401
    if (response.status === 401 && auth) {
        const refreshed = await refreshAccessToken();
        if (refreshed) {
            headers["Authorization"] = `Bearer ${Auth.getAccess()}`;
            response = await fetch(`${API_BASE}${endpoint}`, { ...options, headers });
        } else {
            Auth.clear();
            window.location.href = "index.html";
            return null;
        }
    }

    return response;
}

async function refreshAccessToken() {
    const refresh = Auth.getRefresh();
    if (!refresh) return false;

    try {
        const res = await fetch(`${API_BASE}/users/token/refresh/`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refresh }),
        });

        if (res.ok) {
            const data = await res.json();
            Auth.setTokens(data.access, refresh);
            return true;
        }
        return false;
    } catch {
        return false;
    }
}

// ─────────────────────────────────────────────
// Auth API
// ─────────────────────────────────────────────

const AuthAPI = {
    register: async (data) => {
        const res = await request("POST", "/users/register/", data, false);
        return { ok: res.ok, data: await res.json() };
    },

    login: async (username, password) => {
        const res = await request("POST", "/users/login/", { username, password }, false);
        const data = await res.json();
        if (res.ok) {
            Auth.setTokens(data.access, data.refresh);
        }
        return { ok: res.ok, data };
    },

    logout: async () => {
        const refresh = Auth.getRefresh();
        if (refresh) {
            await request("POST", "/users/logout/", { refresh });
        }
        notificationWS.disconnect();
        Auth.clear();
        window.location.href = "index.html";
    },
};

// ─────────────────────────────────────────────
// Users API
// ─────────────────────────────────────────────

const UsersAPI = {
    getMyProfile: async () => {
        const res = await request("GET", "/users/me/");
        if (res && res.ok) return await res.json();
        return null;
    },

    updateMyProfile: async (data) => {
        const res = await request("PATCH", "/users/me/", data);
        return { ok: res.ok, data: await res.json() };
    },

    getUserProfile: async (username) => {
        const res = await request("GET", `/users/${username}/`);
        if (res && res.ok) return await res.json();
        return null;
    },

    searchUsers: async (query) => {
        const res = await request("GET", `/users/search/?q=${encodeURIComponent(query)}`);
        if (res && res.ok) return await res.json();
        return { results: [] };
    },

    getAllUsers: async () => {
        const res = await request("GET", "/users/all/");
        if (res && res.ok) return await res.json();
        return { results: [] };
    },

    followToggle: async (username) => {
        const res = await request("POST", `/users/${username}/follow/`);
        return { ok: res.ok, data: await res.json() };
    },

    blockToggle: async (username) => {
        const res = await request("POST", `/users/${username}/block/`);
        return { ok: res.ok, data: await res.json() };
    },

    getFollowers: async (username) => {
        const res = await request("GET", `/users/${username}/followers/`);
        if (res && res.ok) return await res.json();
        return { results: [] };
    },

    getFollowing: async (username) => {
        const res = await request("GET", `/users/${username}/following/`);
        if (res && res.ok) return await res.json();
        return { results: [] };
    },

    getBlocked: async () => {
        const res = await request("GET", "/users/blocked/");
        if (res && res.ok) return await res.json();
        return { results: [] };
    },

    changePassword: async (data) => {
        const res = await request("POST", "/users/change-password/", data);
        return { ok: res.ok, data: await res.json() };
    },
};

// ─────────────────────────────────────────────
// Chat API
// ─────────────────────────────────────────────

const ChatAPI = {
    getConversations: async () => {
        const res = await request("GET", "/chat/conversations/");
        if (res && res.ok) return await res.json();
        return { results: [] };
    },

    openConversation: async (username) => {
        const res = await request("POST", "/chat/conversations/open/", { username });
        return { ok: res.ok, data: await res.json() };
    },

    // getConversationMessages: async (conversationId) => {
    //     const res = await request("GET", `/chat/conversations/${conversationId}/messages/`);
    //     if (res && res.ok) return await res.json();
    //     return { results: [] };
    // },


    getConversationMessages: async (conversationId) => {
        let url = `/chat/conversations/${conversationId}/messages/?page_size=1000`;
        const res = await request("GET", url);
        if (res && res.ok) return await res.json();
        return { results: [] };
    },





    getGroups: async () => {
        const res = await request("GET", "/chat/groups/");
        if (res && res.ok) return await res.json();
        return { results: [] };
    },

    createGroup: async (data) => {
        const res = await request("POST", "/chat/groups/", data);
        return { ok: res.ok, data: await res.json() };
    },

    getGroupDetail: async (groupId) => {
        const res = await request("GET", `/chat/groups/${groupId}/`);
        if (res && res.ok) return await res.json();
        return null;
    },

    updateGroup: async (groupId, data) => {
        const res = await request("PATCH", `/chat/groups/${groupId}/update/`, data);
        return { ok: res.ok, data: await res.json() };
    },

    deleteGroup: async (groupId) => {
        const res = await request("DELETE", `/chat/groups/${groupId}/delete/`);
        return { ok: res.ok };
    },

    leaveGroup: async (groupId) => {
        const res = await request("POST", `/chat/groups/${groupId}/leave/`);
        return { ok: res.ok, data: await res.json() };
    },

    addMembers: async (groupId, memberIds) => {
        const res = await request("POST", `/chat/groups/${groupId}/members/add/`, { member_ids: memberIds });
        return { ok: res.ok, data: await res.json() };
    },

    removeMember: async (groupId, userId) => {
        const res = await request("POST", `/chat/groups/${groupId}/members/remove/`, { user_id: userId });
        return { ok: res.ok, data: await res.json() };
    },

   

    getGroupMessages: async (groupId) => {
        const res = await request("GET", `/chat/groups/${groupId}/messages/?page_size=1000`);
        if (res && res.ok) return await res.json();
        return { results: [] };
    },






    deleteMessage: async (messageId) => {
        const res = await request("DELETE", `/chat/messages/${messageId}/delete/`);
        return { ok: res.ok };
    },
};

// ─────────────────────────────────────────────
// WebSocket Manager — Chat
// ─────────────────────────────────────────────

class WSManager {
    constructor() {
        this.socket = null;
        this.currentChatId = null;
        this.currentChatType = null;
        this.onMessage = null;
        this.onDeleted = null;
        this.reconnectAttempts = 0;
        this.maxReconnects = 5;
        this.reconnectDelay = 3000;
    }

    connect(chatId, chatType) {
        this.disconnect();
        this.currentChatId = chatId;
        this.currentChatType = chatType;

        const token = Auth.getAccess();
        const url = `${WS_BASE}/ws/${chatType}/${chatId}/?token=${token}`;

        this.socket = new WebSocket(url);

        this.socket.onopen = () => {
            console.log(`WS connected: ${chatType}/${chatId}`);
            this.reconnectAttempts = 0;
        };

        this.socket.onmessage = (event) => {
            const data = JSON.parse(event.data);
            if (data.type === "message.new" && this.onMessage) {
                this.onMessage(data);
            } else if (data.type === "message.deleted" && this.onDeleted) {
                this.onDeleted(data);
            }
        };

        this.socket.onclose = (event) => {
            if (event.code !== 1000 && this.reconnectAttempts < this.maxReconnects) {
                setTimeout(() => {
                    this.reconnectAttempts++;
                    this.connect(this.currentChatId, this.currentChatType);
                }, this.reconnectDelay);
            }
        };

        this.socket.onerror = (error) => {
            console.error("WS error:", error);
        };
    }

    send(content) {
        if (this.socket && this.socket.readyState === WebSocket.OPEN) {
            this.socket.send(JSON.stringify({ type: "message.send", content }));
            return true;
        }
        return false;
    }

    deleteMessage(messageId) {
        if (this.socket && this.socket.readyState === WebSocket.OPEN) {
            this.socket.send(JSON.stringify({ type: "message.delete", message_id: messageId }));
            return true;
        }
        return false;
    }

    disconnect() {
        if (this.socket) {
            this.socket.close(1000);
            this.socket = null;
        }
        this.reconnectAttempts = 0;
    }

    isConnected() {
        return this.socket && this.socket.readyState === WebSocket.OPEN;
    }
}

const wsManager = new WSManager();

// ─────────────────────────────────────────────
// Notification WebSocket Manager
// ─────────────────────────────────────────────

class NotificationWSManager {
    constructor() {
        this.socket = null;
        this.userId = null;
        this.onNotification = null;
        this.reconnectAttempts = 0;
        this.maxReconnects = 10;
        this.reconnectDelay = 3000;
        this.reconnectTimer = null;
    }

    connect(userId) {
        if (this.socket && this.socket.readyState === WebSocket.OPEN) return;

        this.userId = userId;
        const token = Auth.getAccess();
        const url = `${WS_BASE}/ws/notifications/${userId}/?token=${token}`;

        this.socket = new WebSocket(url);

        this.socket.onopen = () => {
            console.log(`Notification WS connected for user ${userId}`);
            this.reconnectAttempts = 0;
        };

        this.socket.onmessage = (event) => {
            const data = JSON.parse(event.data);
            if (data.type === "notification" && this.onNotification) {
                this.onNotification(data);
            }
        };

        this.socket.onclose = (event) => {
            if (event.code !== 1000 && this.reconnectAttempts < this.maxReconnects) {
                this.reconnectTimer = setTimeout(() => {
                    this.reconnectAttempts++;
                    this.connect(this.userId);
                }, this.reconnectDelay);
            }
        };

        this.socket.onerror = (error) => {
            console.error("Notification WS error:", error);
        };
    }

    disconnect() {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        if (this.socket) {
            this.socket.close(1000);
            this.socket = null;
        }
        this.reconnectAttempts = 0;
    }
}

const notificationWS = new NotificationWSManager();

// ─────────────────────────────────────────────
// Utility Helpers
// ─────────────────────────────────────────────

function formatTime(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDate(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    if (date.toDateString() === today.toDateString()) return "Today";
    if (date.toDateString() === yesterday.toDateString()) return "Yesterday";

    return date.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

function formatLastMessageTime(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    const today = new Date();

    if (date.toDateString() === today.toDateString()) {
        return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }

    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) return "Yesterday";

    return date.toLocaleDateString([], { day: "numeric", month: "short" });
}

function getInitials(name) {
    if (!name) return "?";
    const parts = name.trim().split(" ");
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return parts[0][0].toUpperCase();
}

function showToast(message, type = "default") {
    const container = document.getElementById("toastContainer");
    if (!container) return;
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

function escapeHtml(text) {
    const div = document.createElement("div");
    div.appendChild(document.createTextNode(text));
    return div.innerHTML;
}