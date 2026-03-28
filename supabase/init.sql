-- Supabase Schema for "Talks" App

-- 1. Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. Tables

-- Users Table
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    token_hash TEXT UNIQUE NOT NULL,
    username TEXT,
    avatar TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Posts Table
CREATE TABLE posts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    author_id UUID REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Post Votes Table (To prevent multiple votes from same user)
CREATE TABLE post_votes (
    post_id UUID REFERENCES posts(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    vote_type INT CHECK (vote_type IN (1, -1)),
    PRIMARY KEY (post_id, user_id)
);

-- Chats Table
CREATE TABLE chats (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    post_id UUID REFERENCES posts(id) ON DELETE CASCADE,
    author_id UUID REFERENCES users(id) ON DELETE CASCADE,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Row Level Security (RLS)
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE post_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE chats ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read access for users" ON users FOR SELECT USING (true);
CREATE POLICY "Users can update their own profile" ON users FOR UPDATE USING (auth.uid() = id);

CREATE POLICY "Public read access for posts" ON posts FOR SELECT USING (true);
CREATE POLICY "Users can create posts" ON posts FOR INSERT WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Public read access for post_votes" ON post_votes FOR SELECT USING (true);
CREATE POLICY "Users can vote" ON post_votes FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their vote" ON post_votes FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Public read access for chats" ON chats FOR SELECT USING (true);
CREATE POLICY "Users can chat" ON chats FOR INSERT WITH CHECK (auth.uid() = author_id);

-- 4. Indexes for Performance
CREATE INDEX idx_users_token_hash ON users(token_hash);
CREATE INDEX idx_posts_created_at ON posts(created_at);
CREATE INDEX idx_chats_post_id_created_at ON chats(post_id, created_at);

-- 5. RPC function for Cloudflare Cron to delete unpopular posts dynamically computed
CREATE OR REPLACE FUNCTION delete_unpopular_posts() RETURNS void AS $$
BEGIN
    DELETE FROM posts p
    WHERE p.created_at < NOW() - INTERVAL '72 hours'
    AND (
        SELECT COALESCE(SUM(vote_type), 0)
        FROM post_votes pv
        WHERE pv.post_id = p.id
    ) < 3;
END;
$$ LANGUAGE plpgsql;