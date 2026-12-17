const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const path = require("path");

const app = express();
const db = new Database("socialmedia.db");

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(session({
    secret: process.env.SESSION_SECRET || "social-media-secret-change-this",
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: "lax",
        maxAge: 24 * 60 * 60 * 1000
    }
}));

app.use(express.static(path.join(__dirname, "public")));

// DATABASE TABLES

db.exec(`
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    bio TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(post_id) REFERENCES posts(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS likes (
    user_id INTEGER NOT NULL,
    post_id INTEGER NOT NULL,
    PRIMARY KEY(user_id, post_id),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(post_id) REFERENCES posts(id)
);

CREATE TABLE IF NOT EXISTS followers (
    follower_id INTEGER NOT NULL,
    following_id INTEGER NOT NULL,
    PRIMARY KEY(follower_id, following_id),
    FOREIGN KEY(follower_id) REFERENCES users(id),
    FOREIGN KEY(following_id) REFERENCES users(id),
    CHECK(follower_id != following_id)
);
`);

db.pragma("foreign_keys = ON");

function auth(req, res, next) {
    if (!req.session.userId) {
        return res.status(401).json({ error: "Please login first" });
    }
    next();
}

// REGISTER

app.post("/api/register", (req, res) => {
    const { username, password } = req.body;

    if (!username || !password || username.trim().length < 3 ||
        password.length < 6) {
        return res.status(400).json({
            error: "Username must be at least 3 characters and password at least 6"
        });
    }

    try {
        const hashedPassword = bcrypt.hashSync(password, 10);

        const result = db.prepare(
            "INSERT INTO users (username, password) VALUES (?, ?)"
        ).run(username.trim(), hashedPassword);

        req.session.userId = Number(result.lastInsertRowid);

        res.json({ message: "Registration successful" });
    } catch (error) {
        res.status(400).json({ error: "Username already exists" });
    }
});

// LOGIN

app.post("/api/login", (req, res) => {
    const { username, password } = req.body;

    const user = db.prepare(
        "SELECT * FROM users WHERE username = ?"
    ).get(username);

    if (!user || !bcrypt.compareSync(password || "", user.password)) {
        return res.status(401).json({
            error: "Invalid username or password"
        });
    }

    req.session.userId = user.id;

    res.json({ message: "Login successful" });
});

// LOGOUT

app.post("/api/logout", auth, (req, res) => {
    req.session.destroy(() => {
        res.json({ message: "Logged out successfully" });
    });
});

// CURRENT USER

app.get("/api/me", auth, (req, res) => {
    const user = db.prepare(
        `SELECT id, username, bio FROM users WHERE id = ?`
    ).get(req.session.userId);

    res.json(user);
});

// UPDATE PROFILE

app.put("/api/profile", auth, (req, res) => {
    const bio = String(req.body.bio || "").slice(0, 200);

    db.prepare(
        "UPDATE users SET bio = ? WHERE id = ?"
    ).run(bio, req.session.userId);

    res.json({ message: "Profile updated" });
});
app.get("/api/users", auth, (req, res) => {
    const users = db.prepare(`
        SELECT id, username, bio,
        (SELECT COUNT(*) FROM followers
         WHERE following_id = users.id) AS followers
        FROM users
        WHERE id != ?
        ORDER BY username
    `).all(req.session.userId);

    res.json(users);
});

// VIEW PROFILE

app.get("/api/users/:id", auth, (req, res) => {
    const id = Number(req.params.id);

    const user = db.prepare(`
        SELECT id, username, bio,
        (SELECT COUNT(*) FROM followers WHERE following_id = users.id) AS followers,
        (SELECT COUNT(*) FROM followers WHERE follower_id = users.id) AS following
        FROM users WHERE id = ?
    `).get(id);

    if (!user) {
        return res.status(404).json({ error: "User not found" });
    }

    user.isFollowing = !!db.prepare(
        "SELECT 1 FROM followers WHERE follower_id = ? AND following_id = ?"
    ).get(req.session.userId, id);

    res.json(user);
});

// CREATE POST

app.post("/api/posts", auth, (req, res) => {
    const content = String(req.body.content || "").trim();

    if (!content || content.length > 1000) {
        return res.status(400).json({
            error: "Post must contain 1 to 1000 characters"
        });
    }

    db.prepare(
        "INSERT INTO posts (user_id, content) VALUES (?, ?)"
    ).run(req.session.userId, content);

    res.json({ message: "Post created successfully" });
});

// GET ALL POSTS

app.get("/api/posts", auth, (req, res) => {
    const posts = db.prepare(`
        SELECT
            posts.id,
            posts.content,
            posts.created_at,
            users.id AS user_id,
            users.username,
            (SELECT COUNT(*) FROM likes WHERE post_id = posts.id) AS likes,
            (SELECT COUNT(*) FROM comments WHERE post_id = posts.id) AS comments,
            EXISTS(
                SELECT 1 FROM likes
                WHERE likes.post_id = posts.id
                AND likes.user_id = ?
            ) AS liked
        FROM posts
        JOIN users ON posts.user_id = users.id
        ORDER BY posts.id DESC
    `).all(req.session.userId);

    res.json(posts);
});

// DELETE OWN POST

app.delete("/api/posts/:id", auth, (req, res) => {
    const result = db.prepare(
        "DELETE FROM posts WHERE id = ? AND user_id = ?"
    ).run(req.params.id, req.session.userId);

    if (!result.changes) {
        return res.status(403).json({ error: "Cannot delete this post" });
    }

    res.json({ message: "Post deleted" });
});

// ADD COMMENT

app.post("/api/posts/:id/comments", auth, (req, res) => {
    const content = String(req.body.content || "").trim();

    if (!content || content.length > 500) {
        return res.status(400).json({ error: "Invalid comment" });
    }

    const post = db.prepare(
        "SELECT id FROM posts WHERE id = ?"
    ).get(req.params.id);

    if (!post) {
        return res.status(404).json({ error: "Post not found" });
    }

    db.prepare(
        "INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)"
    ).run(post.id, req.session.userId, content);

    res.json({ message: "Comment added" });
});

// GET COMMENTS

app.get("/api/posts/:id/comments", auth, (req, res) => {
    const comments = db.prepare(`
        SELECT comments.id, comments.content, comments.created_at,
        users.id AS user_id, users.username
        FROM comments
        JOIN users ON comments.user_id = users.id
        WHERE comments.post_id = ?
        ORDER BY comments.id ASC
    `).all(req.params.id);

    res.json(comments);
});

// LIKE / UNLIKE

app.post("/api/posts/:id/like", auth, (req, res) => {
    const postId = Number(req.params.id);

    const post = db.prepare(
        "SELECT id FROM posts WHERE id = ?"
    ).get(postId);

    if (!post) {
        return res.status(404).json({ error: "Post not found" });
    }

    const existing = db.prepare(
        "SELECT 1 FROM likes WHERE user_id = ? AND post_id = ?"
    ).get(req.session.userId, postId);

    if (existing) {
        db.prepare(
            "DELETE FROM likes WHERE user_id = ? AND post_id = ?"
        ).run(req.session.userId, postId);
    } else {
        db.prepare(
            "INSERT INTO likes (user_id, post_id) VALUES (?, ?)"
        ).run(req.session.userId, postId);
    }

    res.json({ liked: !existing });
});

// FOLLOW / UNFOLLOW

app.post("/api/users/:id/follow", auth, (req, res) => {
    const targetId = Number(req.params.id);
    const currentId = req.session.userId;

    if (targetId === currentId) {
        return res.status(400).json({ error: "You cannot follow yourself" });
    }

    const target = db.prepare(
        "SELECT id FROM users WHERE id = ?"
    ).get(targetId);

    if (!target) {
        return res.status(404).json({ error: "User not found" });
    }

    const existing = db.prepare(
        "SELECT 1 FROM followers WHERE follower_id = ? AND following_id = ?"
    ).get(currentId, targetId);

    if (existing) {
        db.prepare(
            "DELETE FROM followers WHERE follower_id = ? AND following_id = ?"
        ).run(currentId, targetId);
    } else {
        db.prepare(
            "INSERT INTO followers (follower_id, following_id) VALUES (?, ?)"
        ).run(currentId, targetId);
    }

    res.json({ following: !existing });
});

// START SERVER

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`Social Media App running at http://localhost:${PORT}`);
});