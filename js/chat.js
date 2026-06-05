// ─────────────────────────────────────────────
// State
// ─────────────────────────────────────────────

let currentUser = null;
let currentChat = null;
let allChats = [];
let selectedGroupMembers = [];
let searchTimeout = null;
let dmSearchTimeout = null;
let groupMemberSearchTimeout = null;
let discoverSearchTimeout = null;
let lastRenderedDate = null;
let allUsers = []; // cache for discover

// ─────────────────────────────────────────────
// Init
// ─────────────────────────────────────────────

document.addEventListener("DOMContentLoaded", async () => {
    if (!Auth.isLoggedIn()) {
        window.location.href = "index.html";
        return;
    }

    const savedTheme = localStorage.getItem("theme") || "light";
    if (savedTheme === "dark") {
        document.documentElement.setAttribute("data-theme", "dark");
        updateThemeIcon(true);
    }

    currentUser = Auth.getUser();
    if (!currentUser) {
        currentUser = await UsersAPI.getMyProfile();
        if (currentUser) Auth.setUser(currentUser);
    }

    await loadAllChats();

    // Connect notification WebSocket for real-time badge updates
    notificationWS.onNotification = handleNotification;
    notificationWS.connect(currentUser.id);

    const messageInput = document.getElementById("messageInput");
    messageInput.addEventListener("input", () => {
        document.getElementById("sendBtn").disabled = messageInput.value.trim() === "";
    });

    initEmojiPicker();

    document.addEventListener("click", (e) => {
        const picker = document.getElementById("emojiPicker");
        if (!picker.contains(e.target) && !e.target.closest(".emoji-btn")) {
            picker.classList.remove("open");
        }
    });

    document.addEventListener("click", (e) => {
        const results = document.getElementById("searchResults");
        const searchInput = document.getElementById("searchInput");
        if (!results.contains(e.target) && e.target !== searchInput) {
            results.classList.remove("open");
        }
    });

    wsManager.onMessage = (data) => handleIncomingMessage(data);
    wsManager.onDeleted = (data) => handleDeletedMessage(data);
});

// ─────────────────────────────────────────────
// Handle Notification (other conversations)
// ─────────────────────────────────────────────

function handleNotification(data) {
    const { chat_type, chat_id, chat_name, content, created_at, sender_full_name, sender_username } = data;

    // Ignore if this is the currently open chat
    if (currentChat && currentChat.id === chat_id && currentChat.type === chat_type) {
        return;
    }

    let chat = allChats.find(c => c.id === chat_id && c.type === chat_type);

    if (chat) {
        chat.lastMessage = { content, created_at, is_deleted: false };
        chat.updatedAt = created_at;
        chat.unreadCount = (parseInt(chat.unreadCount) || 0) + 1;
    } else {
        chat = {
            id: chat_id,
            type: chat_type,
            name: chat_name,
            username: chat_type === "dm" ? sender_username : null,
            lastMessage: { content, created_at, is_deleted: false },
            updatedAt: created_at,
            unreadCount: 1,
            data: {},
        };
        allChats.push(chat);
    }

    allChats.sort((a, b) => {
        const aTime = a.updatedAt ? new Date(a.updatedAt) : new Date(0);
        const bTime = b.updatedAt ? new Date(b.updatedAt) : new Date(0);
        return bTime - aTime;
    });

    renderChatList(allChats);

    // Re-apply active state after re-render
    if (currentChat) {
        const activeEl = document.querySelector(`[data-chat-id="${currentChat.id}"][data-chat-type="${currentChat.type}"]`);
        if (activeEl) activeEl.classList.add("active");
    }

    const preview = content.length > 40 ? content.slice(0, 40) + "..." : content;
    const senderLabel = chat_type === "group" ? `${sender_full_name} in ${chat_name}` : chat_name;
    showToast(`${senderLabel}: ${preview}`);
}

// ─────────────────────────────────────────────
// Load All Chats
// ─────────────────────────────────────────────

async function loadAllChats() {
    const [convsData, groupsData] = await Promise.all([
        ChatAPI.getConversations(),
        ChatAPI.getGroups(),
    ]);

    const conversations = convsData.results || convsData || [];
    const groups = groupsData.results || groupsData || [];

    // Preserve in-memory unread counts so notifications are not wiped
    const existingUnread = {};
    allChats.forEach(c => {
        existingUnread[`${c.type}_${c.id}`] = c.unreadCount || 0;
    });

    const dmChats = conversations.map(c => {
        const other = c.participants.find(p => p.id !== currentUser.id) || c.participants[0];
        const key = `dm_${c.id}`;
        return {
            id: c.id,
            type: "dm",
            name: other.full_name,
            username: other.username,
            subtitle: `@${other.username}`,
            lastMessage: c.last_message,
            updatedAt: c.updated_at,
            // Use in-memory count if higher than server count
            unreadCount: Math.max(existingUnread[key] || 0, c.unread_count || 0),
            data: c,
        };
    });

    const groupChats = groups.map(g => {
        const key = `group_${g.id}`;
        return {
            id: g.id,
            type: "group",
            name: g.name,
            subtitle: `${g.member_count} members`,
            lastMessage: g.last_message,
            updatedAt: g.updated_at,
            // Use in-memory count if higher than server count
            unreadCount: Math.max(existingUnread[key] || 0, g.unread_count || 0),
            data: g,
        };
    });

    allChats = [...dmChats, ...groupChats].sort((a, b) => {
        const aTime = a.updatedAt ? new Date(a.updatedAt) : new Date(0);
        const bTime = b.updatedAt ? new Date(b.updatedAt) : new Date(0);
        return bTime - aTime;
    });

    renderChatList(allChats);
}

// ─────────────────────────────────────────────
// Render Chat List
// ─────────────────────────────────────────────

function renderChatList(chats) {
    const chatList = document.getElementById("chatList");
    const empty = document.getElementById("emptyChatList");

    chatList.querySelectorAll(".chat-list-item").forEach(el => el.remove());

    if (chats.length === 0) {
        empty.style.display = "flex";
        return;
    }

    empty.style.display = "none";

    chats.forEach(chat => {
        const item = createChatListItem(chat);
        chatList.appendChild(item);
    });
}

function createChatListItem(chat) {
    const item = document.createElement("div");
    item.className = "chat-list-item";
    item.dataset.chatId = chat.id;
    item.dataset.chatType = chat.type;

    if (currentChat && currentChat.id === chat.id && currentChat.type === chat.type) {
        item.classList.add("active");
    }

    const initials = getInitials(chat.name);
    const isGroup = chat.type === "group";
    const lastMsg = chat.lastMessage;
    const preview = lastMsg
        ? (lastMsg.is_deleted ? "This message was deleted" : lastMsg.content)
        : (isGroup ? "Group created" : "Start a conversation");
    const time = lastMsg ? formatLastMessageTime(lastMsg.created_at) : "";
    const hasUnread = chat.unreadCount > 0;

    item.innerHTML = `
        <div class="avatar">
            <div class="avatar-circle ${isGroup ? "group" : ""}">${initials}</div>
            ${hasUnread ? `<div class="unread-badge">${chat.unreadCount > 99 ? "99+" : chat.unreadCount}</div>` : ""}
        </div>
        <div class="chat-item-info">
            <div class="chat-item-top">
                <div class="chat-item-name">
                    ${isGroup ? `<span class="chat-type-icon">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                    </span>` : ""}
                    ${escapeHtml(chat.name)}
                </div>
                <span class="chat-item-time ${hasUnread ? "unread" : ""}">${time}</span>
            </div>
            <div class="chat-item-preview ${hasUnread ? "unread" : ""}">${escapeHtml(preview)}</div>
        </div>
    `;

    item.addEventListener("click", () => openChat(chat));
    return item;
}

// ─────────────────────────────────────────────
// Discover People
// ─────────────────────────────────────────────

async function openDiscoverView() {
    document.getElementById("chatsView").style.display = "none";
    const discoverView = document.getElementById("discoverView");
    discoverView.style.display = "flex";
    document.getElementById("discoverSearchInput").value = "";
    await loadDiscoverPeople();
}

function closeDiscoverView() {
    document.getElementById("discoverView").style.display = "none";
    document.getElementById("chatsView").style.display = "flex";
}

async function loadDiscoverPeople(filter = "") {
    const list = document.getElementById("discoverList");
    list.innerHTML = `<div class="loading-messages">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="spin">
            <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
        </svg> Loading...
    </div>`;

    // Fetch following + DM contacts + all users in parallel
    const [followingData, convsData, searchData] = await Promise.all([
        UsersAPI.getFollowing(currentUser.username),
        ChatAPI.getConversations(),
        // UsersAPI.searchUsers(filter || ""),


        filter ? UsersAPI.searchUsers(filter) : UsersAPI.getAllUsers(),




    ]);

    const following = followingData.results || followingData || [];
    const convs = convsData.results || convsData || [];
    const allSearched = searchData.results || searchData || [];

    // DM contacts (people we've chatted with)
    const dmContacts = convs
        .map(c => c.participants.find(p => p.id !== currentUser.id))
        .filter(Boolean);

    // Merge following + dmContacts, deduplicate, sort A→Z
    const contactMap = new Map();
    [...following, ...dmContacts].forEach(u => {
        if (u && u.id !== currentUser.id) contactMap.set(u.id, u);
    });
    const contacts = Array.from(contactMap.values())
        .filter(u => !filter || u.full_name.toLowerCase().includes(filter.toLowerCase()) || u.username.toLowerCase().includes(filter.toLowerCase()))
        .sort((a, b) => a.full_name.localeCompare(b.full_name));

    // Suggestions — users not in contacts and not self
    const contactIds = new Set(contactMap.keys());
    const suggestions = allSearched
        .filter(u => u.id !== currentUser.id && !contactIds.has(u.id))
        .sort((a, b) => a.full_name.localeCompare(b.full_name));

    list.innerHTML = "";

    // ── Contacts Section ──
    if (contacts.length > 0) {
        const header = document.createElement("div");
        header.className = "discover-section-header";
        header.textContent = "Contacts";
        list.appendChild(header);

        contacts.forEach(user => {
            list.appendChild(createDiscoverUserItem(user, true));
        });
    }

    // ── Suggestions Section ──
    if (suggestions.length > 0) {
        const header = document.createElement("div");
        header.className = "discover-section-header";
        header.textContent = "Suggestions";
        list.appendChild(header);

        suggestions.forEach(user => {
            list.appendChild(createDiscoverUserItem(user, false));
        });
    }

    if (contacts.length === 0 && suggestions.length === 0) {
        list.innerHTML = `<div class="discover-empty">No users found.</div>`;
    }
}

function createDiscoverUserItem(user, isContact) {
    const item = document.createElement("div");
    item.className = "discover-user-item";
    item.dataset.userId = user.id;

    item.innerHTML = `
        <div class="avatar-circle sm">${getInitials(user.full_name)}</div>
        <div class="discover-user-info">
            <div class="discover-user-name">${escapeHtml(user.full_name)}</div>
            <div class="discover-user-username">@${escapeHtml(user.username)}</div>
        </div>
        <div class="discover-user-actions">
            ${!isContact ? `
            <button class="btn-sm primary" id="follow-btn-${user.id}" onclick="discoverFollow('${user.username}', ${user.id})">
                Follow
            </button>` : ""}
            <button class="btn-sm outline" onclick="discoverMessage('${user.username}')">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            </button>
        </div>
    `;

    return item;
}

async function discoverFollow(username, userId) {
    const btn = document.getElementById(`follow-btn-${userId}`);
    if (!btn) return;

    const { ok, data } = await UsersAPI.followToggle(username);
    if (ok) {
        if (data.status === "followed") {
            btn.textContent = "Following";
            btn.classList.remove("primary");
            btn.classList.add("outline");
            showToast(`Following ${username}!`, "success");
            // Move to contacts section by reloading
            const filter = document.getElementById("discoverSearchInput").value;
            await loadDiscoverPeople(filter);
        } else {
            btn.textContent = "Follow";
            btn.classList.remove("outline");
            btn.classList.add("primary");
            showToast(`Unfollowed ${username}.`, "success");
            const filter = document.getElementById("discoverSearchInput").value;
            await loadDiscoverPeople(filter);
        }
    } else {
        showToast(data.error || "Action failed.", "error");
    }
}

async function discoverMessage(username) {
    const { ok, data } = await ChatAPI.openConversation(username);
    if (ok) {
        closeDiscoverView();
        await loadAllChats();
        const chat = allChats.find(c => c.type === "dm" && c.username === username);
        if (chat) openChat(chat);
    } else {
        showToast(data.error || "Could not open conversation.", "error");
    }
}

function handleDiscoverSearch(query) {
    clearTimeout(discoverSearchTimeout);
    discoverSearchTimeout = setTimeout(() => {
        loadDiscoverPeople(query.trim());
    }, 300);
}

// ─────────────────────────────────────────────
// Open Chat
// ─────────────────────────────────────────────

async function openChat(chat) {
    // Save reference to previously open chat
    const prevChat = currentChat;
    currentChat = chat;

    // Update active state directly in DOM — no full re-render
    document.querySelectorAll(".chat-list-item").forEach(el => el.classList.remove("active"));
    const activeItem = document.querySelector(`[data-chat-id="${chat.id}"][data-chat-type="${chat.type}"]`);
    if (activeItem) {
        activeItem.classList.add("active");
        // Remove unread badge directly from DOM
        const badge = activeItem.querySelector(".unread-badge");
        if (badge) badge.remove();
        activeItem.querySelector(".chat-item-time")?.classList.remove("unread");
        activeItem.querySelector(".chat-item-preview")?.classList.remove("unread");
    }

    // Zero out unread count in allChats array so future notifications increment correctly
    const chatInList = allChats.find(c => c.id === chat.id && c.type === chat.type);
    if (chatInList) chatInList.unreadCount = 0;

    document.getElementById("chatEmptyState").style.display = "none";
    const wrapper = document.getElementById("activeChatWrapper");
    wrapper.style.display = "flex";

    const isGroup = chat.type === "group";
    const avatar = document.getElementById("chatHeaderAvatar");
    avatar.textContent = getInitials(chat.name);
    avatar.className = `avatar-circle sm ${isGroup ? "group" : ""}`;
    document.getElementById("chatHeaderName").textContent = chat.name;
    document.getElementById("chatHeaderSub").textContent = isGroup
        ? `${chat.data.member_count || ""} members`
        : `@${chat.username || ""}`;

    document.getElementById("messageInput").value = "";
    document.getElementById("sendBtn").disabled = true;
    document.getElementById("messageInput").focus();

    wsManager.connect(chat.id, chat.type);
    await loadMessages(chat);

    document.getElementById("sidebar").classList.add("hidden-mobile");
    document.getElementById("chatMain").classList.add("visible-mobile");
}

// ─────────────────────────────────────────────
// Load Messages
// ─────────────────────────────────────────────

async function loadMessages(chat) {
    const messagesArea = document.getElementById("messagesArea");
    messagesArea.innerHTML = `<div class="loading-messages">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="spin">
            <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
        </svg> Loading messages...
    </div>`;

    let data;
    if (chat.type === "dm") {
        data = await ChatAPI.getConversationMessages(chat.id);
    } else {
        data = await ChatAPI.getGroupMessages(chat.id);
    }

    const messages = data.results || data || [];
    messagesArea.innerHTML = "";
    lastRenderedDate = null;

    if (messages.length === 0) {
        messagesArea.innerHTML = `<div class="empty-chat-list">
            <p style="text-align:center;color:var(--text-muted);font-size:14px;">No messages yet.<br/>Say hello! 👋</p>
        </div>`;
        return;
    }

    messages.forEach(msg => {
        const msgDate = formatDate(msg.created_at);
        if (msgDate !== lastRenderedDate) {
            messagesArea.appendChild(createDateSeparator(msgDate));
            lastRenderedDate = msgDate;
        }
        messagesArea.appendChild(createMessageElement(msg));
    });

    scrollToBottom();
}

// ─────────────────────────────────────────────
// Create Message Element
// ─────────────────────────────────────────────

function createMessageElement(msg) {
    const isSent = msg.sender.id === currentUser.id;
    const wrapper = document.createElement("div");
    wrapper.className = `message-wrapper ${isSent ? "sent" : "received"}`;
    wrapper.dataset.messageId = msg.id;

    const isGroup = currentChat && currentChat.type === "group";
    const senderName = (!isSent && isGroup)
        ? `<div class="message-sender-name">${escapeHtml(msg.sender.full_name)}</div>`
        : "";

    const content = msg.is_deleted ? `<em>This message was deleted</em>` : escapeHtml(msg.content);

    const deleteBtn = (isSent && !msg.is_deleted)
        ? `<button class="message-action-btn" onclick="confirmDeleteMessage(${msg.id})" title="Delete">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/>
                <path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/>
            </svg>
           </button>`
        : "";

    wrapper.innerHTML = `
        ${senderName}
        <div class="message-bubble-wrapper">
            <div class="message-bubble ${msg.is_deleted ? "deleted" : ""}">${content}</div>
            <div class="message-actions">${deleteBtn}</div>
        </div>
        <div class="message-meta">
            <span class="message-time">${formatTime(msg.created_at)}</span>
        </div>
    `;

    return wrapper;
}

function createDateSeparator(dateStr) {
    const div = document.createElement("div");
    div.className = "date-separator";
    div.innerHTML = `<span>${dateStr}</span>`;
    return div;
}

// ─────────────────────────────────────────────
// Send Message
// ─────────────────────────────────────────────

function sendMessage() {
    const input = document.getElementById("messageInput");
    const content = input.value.trim();
    if (!content) return;

    const sent = wsManager.send(content);
    if (sent) {
        input.value = "";
        document.getElementById("sendBtn").disabled = true;
        input.focus();
    } else {
        showToast("Connection lost. Reconnecting...", "error");
    }
}

function handleInputKeydown(event) {
    if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        sendMessage();
    }
}

// ─────────────────────────────────────────────
// Handle Incoming WebSocket Messages
// ─────────────────────────────────────────────

function handleIncomingMessage(data) {
    const messagesArea = document.getElementById("messagesArea");

    const emptyEl = messagesArea.querySelector(".empty-chat-list");
    if (emptyEl) emptyEl.remove();

    const msgDate = formatDate(data.created_at);
    if (msgDate !== lastRenderedDate) {
        messagesArea.appendChild(createDateSeparator(msgDate));
        lastRenderedDate = msgDate;
    }

    const msg = {
        id: data.message_id,
        sender: { id: data.sender_id, full_name: data.sender_full_name, username: data.sender_username },
        content: data.content,
        created_at: data.created_at,
        is_deleted: data.is_deleted,
        is_read: false,
    };

    messagesArea.appendChild(createMessageElement(msg));
    scrollToBottom();
    updateChatListPreview(currentChat.id, currentChat.type, data.content, data.created_at);
}

function handleDeletedMessage(data) {
    const msgEl = document.querySelector(`[data-message-id="${data.message_id}"]`);
    if (msgEl) {
        const bubble = msgEl.querySelector(".message-bubble");
        if (bubble) {
            bubble.classList.add("deleted");
            bubble.innerHTML = "<em>This message was deleted</em>";
        }
        const actions = msgEl.querySelector(".message-actions");
        if (actions) actions.innerHTML = "";
    }
}

// ─────────────────────────────────────────────
// Delete Message
// ─────────────────────────────────────────────

function confirmDeleteMessage(messageId) {
    openConfirmModal(
        "Delete Message",
        "Are you sure you want to delete this message?",
        () => {
            wsManager.deleteMessage(messageId);
            closeModal("confirmModal");
        }
    );
}

// ─────────────────────────────────────────────
// Scroll to Bottom
// ─────────────────────────────────────────────

function scrollToBottom() {
    const area = document.getElementById("messagesArea");
    area.scrollTop = area.scrollHeight;
}

// ─────────────────────────────────────────────
// Update Chat List Preview
// ─────────────────────────────────────────────

function updateChatListPreview(chatId, chatType, content, time) {
    const chat = allChats.find(c => c.id === chatId && c.type === chatType);
    if (chat) {
        chat.lastMessage = { content, created_at: time, is_deleted: false };
        chat.updatedAt = time;
    }

    allChats.sort((a, b) => {
        const aTime = a.updatedAt ? new Date(a.updatedAt) : new Date(0);
        const bTime = b.updatedAt ? new Date(b.updatedAt) : new Date(0);
        return bTime - aTime;
    });

    renderChatList(allChats);
}

function updateUnreadCount(chatId, chatType, count) {
    const chat = allChats.find(c => c.id === chatId && c.type === chatType);
    if (chat) chat.unreadCount = count;
}

// ─────────────────────────────────────────────
// Search
// ─────────────────────────────────────────────

function handleSearch(query) {
    clearTimeout(searchTimeout);
    const results = document.getElementById("searchResults");

    if (!query.trim()) {
        results.classList.remove("open");
        return;
    }

    searchTimeout = setTimeout(async () => {
        const data = await UsersAPI.searchUsers(query);
        const users = data.results || data || [];
        renderSearchResults(users, results);
    }, 300);
}

function renderSearchResults(users, container) {
    container.innerHTML = "";

    if (users.length === 0) {
        container.innerHTML = `<div style="padding:16px;text-align:center;color:var(--text-muted);font-size:13px;">No users found.</div>`;
        container.classList.add("open");
        return;
    }

    users.forEach(user => {
        const item = document.createElement("div");
        item.className = "search-result-item";
        item.innerHTML = `
            <div class="avatar-circle sm">${getInitials(user.full_name)}</div>
            <div class="search-result-info">
                <div class="search-result-name">${escapeHtml(user.full_name)}</div>
                <div class="search-result-username">@${escapeHtml(user.username)}</div>
            </div>
            <button class="btn-sm primary" onclick="startDMFromSearch('${user.username}')">Message</button>
        `;
        container.appendChild(item);
    });

    container.classList.add("open");
}

async function startDMFromSearch(username) {
    document.getElementById("searchResults").classList.remove("open");
    document.getElementById("searchInput").value = "";

    const { ok, data } = await ChatAPI.openConversation(username);
    if (ok) {
        await loadAllChats();
        const chat = allChats.find(c => c.type === "dm" && c.username === username);
        if (chat) openChat(chat);
    } else {
        showToast(data.error || "Could not open conversation.", "error");
    }
}

// ─────────────────────────────────────────────
// New DM Modal
// ─────────────────────────────────────────────

function openNewDMModal() {
    document.getElementById("dmSearchInput").value = "";
    document.getElementById("dmSearchResults").innerHTML = "";
    openModal("newDMModal");
}

function handleDMSearch(query) {
    clearTimeout(dmSearchTimeout);
    const results = document.getElementById("dmSearchResults");

    if (!query.trim()) { results.innerHTML = ""; return; }

    dmSearchTimeout = setTimeout(async () => {
        const data = await UsersAPI.searchUsers(query);
        const users = data.results || data || [];

        results.innerHTML = "";
        if (users.length === 0) {
            results.innerHTML = `<div style="padding:12px;text-align:center;color:var(--text-muted);font-size:13px;">No users found.</div>`;
            return;
        }

        users.forEach(user => {
            const item = document.createElement("div");
            item.className = "search-result-item";
            item.innerHTML = `
                <div class="avatar-circle sm">${getInitials(user.full_name)}</div>
                <div class="search-result-info">
                    <div class="search-result-name">${escapeHtml(user.full_name)}</div>
                    <div class="search-result-username">@${escapeHtml(user.username)}</div>
                </div>
            `;
            item.addEventListener("click", async () => {
                closeModal("newDMModal");
                const { ok, data: convData } = await ChatAPI.openConversation(user.username);
                if (ok) {
                    await loadAllChats();
                    const chat = allChats.find(c => c.type === "dm" && c.username === user.username);
                    if (chat) openChat(chat);
                } else {
                    showToast(convData.error || "Could not open conversation.", "error");
                }
            });
            results.appendChild(item);
        });
    }, 300);
}

// ─────────────────────────────────────────────
// New Group Modal
// ─────────────────────────────────────────────

function openNewGroupModal() {
    document.getElementById("groupNameInput").value = "";
    document.getElementById("groupDescInput").value = "";
    document.getElementById("groupMembersSearch").value = "";
    document.getElementById("groupMemberResults").innerHTML = "";
    document.getElementById("selectedMembers").innerHTML = "";
    selectedGroupMembers = [];
    openModal("newGroupModal");
}

function handleGroupMemberSearch(query) {
    clearTimeout(groupMemberSearchTimeout);
    const results = document.getElementById("groupMemberResults");

    if (!query.trim()) { results.innerHTML = ""; return; }

    groupMemberSearchTimeout = setTimeout(async () => {
        const data = await UsersAPI.searchUsers(query);
        const users = data.results || data || [];

        results.innerHTML = "";
        users.forEach(user => {
            if (selectedGroupMembers.find(m => m.id === user.id)) return;

            const item = document.createElement("div");
            item.className = "search-result-item";
            item.innerHTML = `
                <div class="avatar-circle sm">${getInitials(user.full_name)}</div>
                <div class="search-result-info">
                    <div class="search-result-name">${escapeHtml(user.full_name)}</div>
                    <div class="search-result-username">@${escapeHtml(user.username)}</div>
                </div>
                <button class="btn-sm primary">Add</button>
            `;
            item.querySelector("button").addEventListener("click", () => {
                addGroupMember(user);
                results.innerHTML = "";
                document.getElementById("groupMembersSearch").value = "";
            });
            results.appendChild(item);
        });
    }, 300);
}

function addGroupMember(user) {
    if (selectedGroupMembers.find(m => m.id === user.id)) return;
    selectedGroupMembers.push(user);

    const container = document.getElementById("selectedMembers");
    const tag = document.createElement("div");
    tag.style.cssText = "display:flex;align-items:center;gap:6px;background:var(--primary-light);color:var(--primary-hover);padding:4px 10px;border-radius:999px;font-size:13px;font-weight:600;";
    tag.dataset.userId = user.id;
    tag.innerHTML = `${escapeHtml(user.full_name)} <button onclick="removeGroupMember(${user.id})" style="background:none;border:none;cursor:pointer;color:inherit;font-size:16px;line-height:1;padding:0;">&times;</button>`;
    container.appendChild(tag);
}

function removeGroupMember(userId) {
    selectedGroupMembers = selectedGroupMembers.filter(m => m.id !== userId);
    const tag = document.querySelector(`[data-user-id="${userId}"]`);
    if (tag) tag.remove();
}

async function createGroup() {
    const name = document.getElementById("groupNameInput").value.trim();
    const description = document.getElementById("groupDescInput").value.trim();

    if (!name) { showToast("Group name is required.", "error"); return; }

    const memberIds = selectedGroupMembers.map(m => m.id);
    const { ok, data } = await ChatAPI.createGroup({ name, description, member_ids: memberIds });

    if (ok) {
        closeModal("newGroupModal");
        showToast("Group created!", "success");
        await loadAllChats();
        const chat = allChats.find(c => c.type === "group" && c.id === data.id);
        if (chat) openChat(chat);
    } else {
        const msg = Object.values(data)[0];
        showToast(Array.isArray(msg) ? msg[0] : msg, "error");
    }
}

// ─────────────────────────────────────────────
// Chat Info / Profile Panel
// ─────────────────────────────────────────────

async function openChatInfo() {
    if (!currentChat) return;

    const panel = document.getElementById("profilePanel");
    const body = document.getElementById("profilePanelBody");
    const title = document.getElementById("profilePanelTitle");

    if (currentChat.type === "dm") {
        title.textContent = "Contact Info";
        const user = await UsersAPI.getUserProfile(currentChat.username);
        if (!user) return;

        body.innerHTML = `
            <div class="profile-avatar-large">${getInitials(user.full_name)}</div>
            <div class="profile-info">
                <div class="profile-fullname">${escapeHtml(user.full_name)}</div>
                <div class="profile-username">@${escapeHtml(user.username)}</div>
                ${user.bio ? `<div class="profile-bio">${escapeHtml(user.bio)}</div>` : ""}
            </div>
            <div class="profile-stats">
                <div class="profile-stat clickable-stat" onclick="showFollowersList('${user.username}', 'followers')">
                    <div class="profile-stat-value">${user.followers_count}</div>
                    <div class="profile-stat-label">Followers</div>
                </div>
                <div class="profile-stat clickable-stat" onclick="showFollowersList('${user.username}', 'following')">
                    <div class="profile-stat-value">${user.following_count}</div>
                    <div class="profile-stat-label">Following</div>
                </div>
            </div>
            <div class="profile-actions">
                <button class="profile-action-btn" id="followBtn" onclick="toggleFollow('${user.username}', this)">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>
                    ${user.is_following ? "Unfollow" : "Follow"}
                </button>
                <button class="profile-action-btn danger" id="blockBtn" onclick="toggleBlock('${user.username}', this)">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>
                    ${user.is_blocked ? "Unblock" : "Block"}
                </button>
            </div>
        `;
    } else {
        title.textContent = "Group Info";
        const group = await ChatAPI.getGroupDetail(currentChat.id);
        if (!group) return;

        const isCreator = group.creator.id === currentUser.id;
        const isAdmin = group.is_admin;

        const membersList = group.members.map(m => `
            <div class="member-item">
                <div class="avatar-circle sm">${getInitials(m.user.full_name)}</div>
                <div class="member-item-info">
                    <div class="member-item-name">${escapeHtml(m.user.full_name)}</div>
                    ${m.is_admin ? `<div class="member-item-role">Admin</div>` : ""}
                </div>
                ${isAdmin && m.user.id !== currentUser.id && m.user.id !== group.creator.id
                    ? `<button class="btn-sm red" onclick="removeMember(${group.id}, ${m.user.id})">Remove</button>`
                    : ""}
            </div>
        `).join("");

        body.innerHTML = `
            <div class="profile-avatar-large group">${getInitials(group.name)}</div>
            <div class="profile-info">
                <div class="profile-fullname">${escapeHtml(group.name)}</div>
                ${group.description ? `<div class="profile-bio">${escapeHtml(group.description)}</div>` : ""}
                <div class="profile-username">${group.member_count} members · Created by ${escapeHtml(group.creator.full_name)}</div>
            </div>
            <div class="divider"></div>
            <div style="font-family:var(--font-main);font-size:13px;font-weight:600;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;">Members</div>
            <div class="members-list">${membersList}</div>
            <div class="profile-actions">
                ${isAdmin ? `
                <button class="profile-action-btn" onclick="openEditGroupModal(${group.id}, '${escapeHtml(group.name)}', '${escapeHtml(group.description)}')">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    Edit Group
                </button>` : ""}
                ${isCreator ? `
                <button class="profile-action-btn danger" onclick="confirmDeleteGroup(${group.id})">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
                    Delete Group
                </button>` : `
                <button class="profile-action-btn danger" onclick="confirmLeaveGroup(${group.id})">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
                    Leave Group
                </button>`}
            </div>
        `;
    }

    panel.classList.add("open");
}

function closeProfilePanel() {
    document.getElementById("profilePanel").classList.remove("open");
}

// ─────────────────────────────────────────────
// Clickable Followers/Following
// ─────────────────────────────────────────────

async function showFollowersList(username, type) {
    const body = document.getElementById("profilePanelBody");
    const title = document.getElementById("profilePanelTitle");

    title.textContent = type === "followers" ? "Followers" : "Following";
    body.innerHTML = `<div class="loading-messages"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="spin"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg> Loading...</div>`;

    const data = type === "followers"
        ? await UsersAPI.getFollowers(username)
        : await UsersAPI.getFollowing(username);

    const users = data.results || data || [];

    body.innerHTML = `
        <button class="profile-action-btn" onclick="openChatInfo()" style="margin-bottom:8px;">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
            Back
        </button>
        ${users.length === 0
            ? `<p class="text-muted text-center">No ${type} yet.</p>`
            : users.map(u => `
                <div class="member-item" style="cursor:pointer;" onclick="discoverMessage('${u.username}')">
                    <div class="avatar-circle sm">${getInitials(u.full_name)}</div>
                    <div class="member-item-info">
                        <div class="member-item-name">${escapeHtml(u.full_name)}</div>
                        <div style="font-size:12px;color:var(--text-muted);">@${escapeHtml(u.username)}</div>
                    </div>
                </div>
            `).join("")}
    `;
}

// ─────────────────────────────────────────────
// My Profile
// ─────────────────────────────────────────────

async function openMyProfile() {
    const panel = document.getElementById("profilePanel");
    const body = document.getElementById("profilePanelBody");
    const title = document.getElementById("profilePanelTitle");

    title.textContent = "My Profile";
    const user = await UsersAPI.getMyProfile();
    if (!user) return;

    currentUser = user;
    Auth.setUser(user);

    body.innerHTML = `
        <div class="profile-avatar-large">${getInitials(user.full_name)}</div>
        <div class="profile-info">
            <div class="profile-fullname">${escapeHtml(user.full_name)}</div>
            <div class="profile-username">@${escapeHtml(user.username)}</div>
            ${user.bio ? `<div class="profile-bio">${escapeHtml(user.bio)}</div>` : ""}
        </div>
        <div class="profile-stats">
            <div class="profile-stat clickable-stat" onclick="showMyFollowersList('followers')">
                <div class="profile-stat-value">${user.followers_count}</div>
                <div class="profile-stat-label">Followers</div>
            </div>
            <div class="profile-stat clickable-stat" onclick="showMyFollowersList('following')">
                <div class="profile-stat-value">${user.following_count}</div>
                <div class="profile-stat-label">Following</div>
            </div>
        </div>
        <div class="profile-actions">
            <button class="profile-action-btn" onclick="openEditProfile()">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                Edit Profile
            </button>
            <button class="profile-action-btn" onclick="toggleTheme()">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
                Toggle Dark Mode
            </button>
            <button class="profile-action-btn danger" onclick="handleLogout()">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
                Logout
            </button>
        </div>
    `;

    panel.classList.add("open");
}

async function showMyFollowersList(type) {
    await showFollowersList(currentUser.username, type);
    const backBtn = document.querySelector("#profilePanelBody .profile-action-btn");
    if (backBtn) backBtn.onclick = openMyProfile;
}

function openEditProfile() {
    closeProfilePanel();
    const user = currentUser;
    document.getElementById("editGroupName").placeholder = "Full name";
    document.getElementById("editGroupName").value = user.full_name;
    document.getElementById("editGroupDesc").placeholder = "Bio";
    document.getElementById("editGroupDesc").value = user.bio || "";

    const saveBtn = document.getElementById("editGroupModal").querySelector(".btn-primary");
    saveBtn.onclick = saveProfileEdit;
    document.getElementById("editGroupModal").querySelector("h3").textContent = "Edit Profile";
    openModal("editGroupModal");
}

async function saveProfileEdit() {
    const full_name = document.getElementById("editGroupName").value.trim();
    const bio = document.getElementById("editGroupDesc").value.trim();

    if (!full_name) { showToast("Full name is required.", "error"); return; }

    const { ok } = await UsersAPI.updateMyProfile({ full_name, bio });
    if (ok) {
        closeModal("editGroupModal");
        showToast("Profile updated!", "success");
        currentUser = await UsersAPI.getMyProfile();
        Auth.setUser(currentUser);
    } else {
        showToast("Failed to update profile.", "error");
    }
}

// ─────────────────────────────────────────────
// Follow / Block
// ─────────────────────────────────────────────

async function toggleFollow(username, btn) {
    const { ok, data } = await UsersAPI.followToggle(username);
    if (ok) {
        const isNowFollowing = data.status === "followed";
        btn.childNodes[btn.childNodes.length - 1].textContent = isNowFollowing ? " Unfollow" : " Follow";
        showToast(isNowFollowing ? "Followed!" : "Unfollowed!", "success");
    } else {
        showToast(data.error || "Action failed.", "error");
    }
}

async function toggleBlock(username, btn) {
    const { ok, data } = await UsersAPI.blockToggle(username);
    if (ok) {
        const isNowBlocked = data.status === "blocked";
        btn.childNodes[btn.childNodes.length - 1].textContent = isNowBlocked ? " Unblock" : " Block";
        showToast(isNowBlocked ? "User blocked." : "User unblocked.", "success");
    } else {
        showToast(data.error || "Action failed.", "error");
    }
}

// ─────────────────────────────────────────────
// Group Actions
// ─────────────────────────────────────────────

function openEditGroupModal(groupId, name, description) {
    closeProfilePanel();
    document.getElementById("editGroupName").value = name;
    document.getElementById("editGroupDesc").value = description;

    const saveBtn = document.getElementById("editGroupModal").querySelector(".btn-primary");
    saveBtn.onclick = () => saveGroupEdit(groupId);
    document.getElementById("editGroupModal").querySelector("h3").textContent = "Edit Group";
    openModal("editGroupModal");
}

async function saveGroupEdit(groupId) {
    const name = document.getElementById("editGroupName").value.trim();
    const description = document.getElementById("editGroupDesc").value.trim();

    if (!name) { showToast("Group name is required.", "error"); return; }

    const { ok } = await ChatAPI.updateGroup(groupId, { name, description });
    if (ok) {
        closeModal("editGroupModal");
        showToast("Group updated!", "success");
        await loadAllChats();
        if (currentChat && currentChat.id === groupId) {
            document.getElementById("chatHeaderName").textContent = name;
            currentChat.name = name;
        }
    } else {
        showToast("Failed to update group.", "error");
    }
}

function confirmDeleteGroup(groupId) {
    closeProfilePanel();
    openConfirmModal(
        "Delete Group",
        "Are you sure you want to delete this group? This action cannot be undone.",
        async () => {
            const { ok } = await ChatAPI.deleteGroup(groupId);
            if (ok) {
                closeModal("confirmModal");
                showToast("Group deleted.", "success");
                resetChatArea();
                await loadAllChats();
            } else {
                showToast("Failed to delete group.", "error");
            }
        }
    );
}

function confirmLeaveGroup(groupId) {
    closeProfilePanel();
    openConfirmModal(
        "Leave Group",
        "Are you sure you want to leave this group?",
        async () => {
            const { ok, data } = await ChatAPI.leaveGroup(groupId);
            if (ok) {
                closeModal("confirmModal");
                showToast("You left the group.", "success");
                resetChatArea();
                await loadAllChats();
            } else {
                showToast(data.error || "Failed to leave group.", "error");
            }
        }
    );
}

async function removeMember(groupId, userId) {
    const { ok, data } = await ChatAPI.removeMember(groupId, userId);
    if (ok) {
        showToast(data.message || "Member removed.", "success");
        openChatInfo();
    } else {
        showToast(data.error || "Failed to remove member.", "error");
    }
}

// ─────────────────────────────────────────────
// Reset Chat Area
// ─────────────────────────────────────────────

function resetChatArea() {
    currentChat = null;
    lastRenderedDate = null;
    wsManager.disconnect();
    document.getElementById("chatEmptyState").style.display = "flex";
    document.getElementById("activeChatWrapper").style.display = "none";
    document.querySelectorAll(".chat-list-item").forEach(el => el.classList.remove("active"));
    document.getElementById("sidebar").classList.remove("hidden-mobile");
    document.getElementById("chatMain").classList.remove("visible-mobile");
}

// ─────────────────────────────────────────────
// Mobile Navigation
// ─────────────────────────────────────────────

function goBackToSidebar(event) {
    event.stopPropagation();
    document.getElementById("sidebar").classList.remove("hidden-mobile");
    document.getElementById("chatMain").classList.remove("visible-mobile");
}

// ─────────────────────────────────────────────
// Theme Toggle
// ─────────────────────────────────────────────

function toggleTheme() {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    if (isDark) {
        document.documentElement.removeAttribute("data-theme");
        localStorage.setItem("theme", "light");
        updateThemeIcon(false);
    } else {
        document.documentElement.setAttribute("data-theme", "dark");
        localStorage.setItem("theme", "dark");
        updateThemeIcon(true);
    }
}

function updateThemeIcon(isDark) {
    const icon = document.getElementById("themeIcon");
    if (!icon) return;
    if (isDark) {
        icon.innerHTML = `<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>`;
    } else {
        icon.innerHTML = `<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>`;
    }
}

// ─────────────────────────────────────────────
// Emoji Picker
// ─────────────────────────────────────────────

const EMOJIS = [
    "😀","😃","😄","😁","😆","😅","🤣","😂","🙂","🙃","😉","😊","😇","🥰","😍","🤩",
    "😘","😗","😚","😙","🥲","😋","😛","😜","🤪","😝","🤑","🤗","🤭","🤫","🤔","🤐",
    "🤨","😐","😑","😶","😏","😒","🙄","😬","🤥","😌","😔","😪","🤤","😴","😷","🤒",
    "🤕","🤢","🤮","🤧","🥵","🥶","🥴","😵","🤯","🤠","🥳","🥸","😎","🤓","🧐","😕",
    "😟","🙁","☹️","😮","😯","😲","😳","🥺","😦","😧","😨","😰","😥","😢","😭","😱",
    "😖","😣","😞","😓","😩","😫","🥱","😤","😡","😠","🤬","😈","👿","💀","☠️","💩",
    "👋","🤚","🖐","✋","🖖","👌","🤌","🤏","✌️","🤞","🤟","🤘","🤙","👈","👉","👆",
    "👍","👎","✊","👊","🤛","🤜","👏","🙌","👐","🤲","🤝","🙏","✍️","💪","🦾","🦿",
    "❤️","🧡","💛","💚","💙","💜","🖤","🤍","🤎","💔","❣️","💕","💞","💓","💗","💖",
    "🔥","💥","✨","🌟","⭐","🌈","☀️","🌙","❄️","💫","🎉","🎊","🎈","🎁","🏆","🥇",
];

function initEmojiPicker() {
    const grid = document.getElementById("emojiGrid");
    EMOJIS.forEach(emoji => {
        const btn = document.createElement("button");
        btn.className = "emoji-item";
        btn.textContent = emoji;
        btn.onclick = () => insertEmoji(emoji);
        grid.appendChild(btn);
    });
}

function toggleEmojiPicker() {
    document.getElementById("emojiPicker").classList.toggle("open");
}

function insertEmoji(emoji) {
    const input = document.getElementById("messageInput");
    const pos = input.selectionStart;
    const val = input.value;
    input.value = val.slice(0, pos) + emoji + val.slice(pos);
    input.selectionStart = input.selectionEnd = pos + emoji.length;
    input.focus();
    document.getElementById("sendBtn").disabled = input.value.trim() === "";
}

// ─────────────────────────────────────────────
// Modal Helpers
// ─────────────────────────────────────────────

function openModal(id) { document.getElementById(id).classList.add("open"); }
function closeModal(id) { document.getElementById(id).classList.remove("open"); }

function openConfirmModal(title, text, onConfirm) {
    document.getElementById("confirmModalTitle").textContent = title;
    document.getElementById("confirmModalText").textContent = text;
    document.getElementById("confirmModalBtn").onclick = onConfirm;
    openModal("confirmModal");
}

document.addEventListener("click", (e) => {
    if (e.target.classList.contains("modal-overlay")) {
        e.target.classList.remove("open");
    }
});

// ─────────────────────────────────────────────
// Logout
// ─────────────────────────────────────────────

function handleLogout() {
    closeProfilePanel();
    openConfirmModal(
        "Logout",
        "Are you sure you want to logout?",
        async () => {
            wsManager.disconnect();
            await AuthAPI.logout();
        }
    );
}