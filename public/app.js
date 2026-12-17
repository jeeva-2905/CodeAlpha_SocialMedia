let loginMode = true;
let currentUser = null;

const $ = id => document.getElementById(id);

function notify(message) {
    const box = $("message");
    box.textContent = message;
    box.style.display = "block";

    setTimeout(() => {
        box.style.display = "none";
    }, 2500);
}

async function api(url, method = "GET", data = null) {
    const options = {
        method,
        headers: {}
    };

    if (data) {
        options.headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(data);
    }

    const response = await fetch(url, options);
    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.error || "Something went wrong");
    }

    return result;
}

function showLogin() {
    loginMode = true;
    $("authButton").textContent = "Login";
    $("authMessage").textContent = "";
}

function showRegister() {
    loginMode = false;
    $("authButton").textContent = "Register";
    $("authMessage").textContent = "";
}

$("authForm").addEventListener("submit", async event => {
    event.preventDefault();

    const username = $("username").value.trim();
    const password = $("password").value;

    try {
        const result = await api(
            loginMode ? "/api/login" : "/api/register",
            "POST",
            { username, password }
        );

        notify(result.message);
        $("authForm").reset();
        await loadApp();

    } catch (error) {
        $("authMessage").textContent = error.message;
    }
});

async function loadApp() {
    try {
        currentUser = await api("/api/me");

        $("authSection").style.display = "none";
        $("appSection").style.display = "block";
        $("navigation").style.display = "flex";

        await showFeed();

    } catch (error) {
        $("authSection").style.display = "block";
        $("appSection").style.display = "none";
        $("navigation").style.display = "none";
    }
}

async function logout() {
    try {
        await api("/api/logout", "POST");
        currentUser = null;
        location.reload();
    } catch (error) {
        notify(error.message);
    }
}

function showSection(section) {
    ["feedSection", "profileSection", "usersSection"].forEach(id => {
        $(id).style.display = id === section ? "block" : "none";
    });
}

async function showFeed() {
    showSection("feedSection");
    await loadPosts();
}

async function createPost() {
    const content = $("postContent").value.trim();

    if (!content) {
        return notify("Please write something first");
    }

    try {
        await api("/api/posts", "POST", { content });
        $("postContent").value = "";
        notify("Post published!");
        await loadPosts();
    } catch (error) {
        notify(error.message);
    }
}

async function loadPosts() {
    const container = $("postsContainer");
    container.innerHTML = "<p class='empty'>Loading posts...</p>";

    try {
        const posts = await api("/api/posts");

        if (!posts.length) {
            container.innerHTML =
                "<p class='empty'>No posts yet. Be the first to share!</p>";
            return;
        }

        container.innerHTML = "";

        posts.forEach(post => {
            const card = document.createElement("article");
            card.className = "post-card";

            const heading = document.createElement("h3");
            heading.textContent = "@" + post.username;
            heading.onclick = () => viewProfile(post.user_id);

            const date = document.createElement("p");
            date.className = "date";
            date.textContent = new Date(post.created_at + " UTC")
                .toLocaleString();

            const content = document.createElement("p");
            content.className = "content";
            content.textContent = post.content;

            const actions = document.createElement("div");
            actions.className = "post-actions";

            const like = document.createElement("button");
            like.textContent =
                (post.liked ? "❤️" : "🤍") + " Like (" + post.likes + ")";
            if (post.liked) like.classList.add("active");
            like.onclick = () => toggleLike(post.id);

            const commentButton = document.createElement("button");
            commentButton.textContent =
                "💬 Comments (" + post.comments + ")";
            commentButton.onclick = () =>
                loadComments(post.id, commentsArea);

            actions.append(like, commentButton);

            if (post.user_id === currentUser.id) {
                const deleteButton = document.createElement("button");
                deleteButton.textContent = "Delete";
                deleteButton.onclick = () => deletePost(post.id);
                actions.appendChild(deleteButton);
            }

            const commentsArea = document.createElement("div");
            commentsArea.className = "comments";
            commentsArea.innerHTML = "<h4>Comments</h4>";

            const commentForm = document.createElement("form");
            commentForm.className = "comment-form";

            const input = document.createElement("input");
            input.placeholder = "Write a comment...";
            input.maxLength = 500;
            input.required = true;

            const submit = document.createElement("button");
            submit.type = "submit";
            submit.textContent = "Send";

            commentForm.append(input, submit);

            commentForm.onsubmit = async event => {
                event.preventDefault();

                try {
                    await api(
                        `/api/posts/${post.id}/comments`,
                        "POST",
                        { content: input.value.trim() }
                    );
                    await loadComments(post.id, commentsArea);
                    await loadPosts();
                    notify("Comment added");
                } catch (error) {
                    notify(error.message);
                }
            };

            commentsArea.appendChild(commentForm);

            card.append(heading, date, content, actions, commentsArea);
            container.appendChild(card);
        });

    } catch (error) {
        container.textContent = error.message;
    }
}

async function toggleLike(id) {
    try {
        await api(`/api/posts/${id}/like`, "POST");
        await loadPosts();
    } catch (error) {
        notify(error.message);
    }
}

async function deletePost(id) {
    if (!confirm("Are you sure you want to delete this post?")) return;

    try {
        await api(`/api/posts/${id}`, "DELETE");
        notify("Post deleted");
        await loadPosts();
    } catch (error) {
        notify(error.message);
    }
}

async function loadComments(postId, area) {
    try {
        const comments = await api(`/api/posts/${postId}/comments`);

        area.querySelectorAll(".comment").forEach(el => el.remove());

        const form = area.querySelector(".comment-form");

        comments.forEach(comment => {
            const div = document.createElement("div");
            div.className = "comment";

            const name = document.createElement("strong");
            name.textContent = "@" + comment.username + ": ";

            const text = document.createElement("span");
            text.textContent = comment.content;

            div.append(name, text);
            area.insertBefore(div, form);
        });

    } catch (error) {
        notify(error.message);
    }
}

async function showProfile() {
    showSection("profileSection");

    try {
        const user = await api(`/api/users/${currentUser.id}`);

        $("profileName").textContent = "@" + user.username;
        $("profileBio").textContent = user.bio || "No bio added yet.";
        $("bioInput").value = user.bio || "";
        $("followerCount").textContent =
            user.followers + " Followers";
        $("followingCount").textContent =
            user.following + " Following";

    } catch (error) {
        notify(error.message);
    }
}

async function updateProfile() {
    try {
        const bio = $("bioInput").value;

        await api("/api/profile", "PUT", { bio });

        notify("Profile updated!");
        await showProfile();

    } catch (error) {
        notify(error.message);
    }
}

async function viewProfile(id) {
    try {
        const user = await api(`/api/users/${id}`);

        const container = $("postsContainer");
        showSection("feedSection");

        container.innerHTML = "";

        const card = document.createElement("div");
        card.className = "profile-card";

        const heading = document.createElement("h2");
        heading.textContent = "@" + user.username;

        const bio = document.createElement("p");
        bio.textContent = user.bio || "No bio added yet.";

        const stats = document.createElement("p");
        stats.textContent =
            `${user.followers} Followers | ${user.following} Following`;

        card.append(heading, bio, stats);

        if (id !== currentUser.id) {
            const follow = document.createElement("button");
            follow.textContent = user.isFollowing ? "Unfollow" : "Follow";

            follow.onclick = async () => {
                try {
                    await api(`/api/users/${id}/follow`, "POST");
                    await viewProfile(id);
                } catch (error) {
                    notify(error.message);
                }
            };

            card.appendChild(follow);
        }

        const back = document.createElement("button");
        back.textContent = "Back to Feed";
        back.style.marginTop = "12px";
        back.onclick = showFeed;

        card.appendChild(back);
        container.appendChild(card);

    } catch (error) {
        notify(error.message);
    }
}

async function showUsers() {
    showSection("usersSection");

    const container = $("usersContainer");
    container.innerHTML = "<p class='empty'>Loading users...</p>";

    try {
        const users = await api("/api/users");
        container.innerHTML = "";

        if (!users.length) {
            container.innerHTML =
                "<p class='empty'>No other users registered yet.</p>";
            return;
        }

        users.forEach(user => {
            const card = document.createElement("div");
            card.className = "user-card";

            const info = document.createElement("div");

            const heading = document.createElement("h3");
            heading.textContent = "@" + user.username;
            heading.onclick = () => viewProfile(user.id);

            const bio = document.createElement("p");
            bio.textContent = user.bio || "No bio added yet.";

            info.append(heading, bio);

            const button = document.createElement("button");
            button.textContent = "View Profile";
            button.onclick = () => viewProfile(user.id);

            card.append(info, button);
            container.appendChild(card);
        });

    } catch (error) {
        notify(error.message);
    }
}
loadApp();