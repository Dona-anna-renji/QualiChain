import { useEffect, useState } from "react";
import api from "../api";

export default function Posts() {
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const userJson = localStorage.getItem("user");
  const user = userJson ? JSON.parse(userJson) : null;

  // ----------------------------------------
  // FETCH POSTS
  // ----------------------------------------
  const fetchPosts = async () => {
    try {
      setLoading(true);
      setError("");
      setInfo("");

      const res = await api.get("/posts");
      let postsList = res.data;

      if (user) {
        const upRes = await api.get(`/users/${user.id}/upvotes`);
        const downRes = await api.get(`/users/${user.id}/downvotes`);

        const upSet = new Set(upRes.data.map(p => p.post_id));
        const downSet = new Set(downRes.data.map(p => p.post_id));

        postsList = postsList.map(p => ({
          ...p,
          hasUpvoted: upSet.has(p.id),
          hasDownvoted: downSet.has(p.id)
        }));
      }

      setPosts(postsList);
    } catch (err) {
      console.error(err);
      setError("Failed to load posts");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPosts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ----------------------------------------
  // UPVOTE
  // ----------------------------------------
  const handleUpvote = async (postId) => {
    if (!user) {
      setError("You must be logged in to upvote.");
      return;
    }

    try {
      await api.post(`/posts/${postId}/upvote`, {
        user_id: user.id
      });
      await fetchPosts();
    } catch (err) {
      setError(err.response?.data?.error || "Upvote failed");
    }
  };

  // ----------------------------------------
  // DOWNVOTE
  // ----------------------------------------
  const handleDownvote = async (postId) => {
    if (!user) {
      setError("You must be logged in to downvote.");
      return;
    }

    try {
      await api.post(`/posts/${postId}/downvote`, {
        user_id: user.id
      });
      await fetchPosts();
    } catch (err) {
      setError(err.response?.data?.error || "Downvote failed");
    }
  };

  // ----------------------------------------
  // CLAIM
  // ----------------------------------------
  const handleClaim = async (postId) => {
    if (!user) {
      setError("You must be logged in to claim rewards.");
      return;
    }

    try {
      const res = await api.post(`/posts/${postId}/claim`, {
        user_id: user.id
      });

      setInfo(
        `Claimed ${res.data.tokens_awarded} tokens. Tx: ${res.data.txHash.slice(
          0,
          18
        )}…`
      );
    } catch (err) {
      setError(err.response?.data?.error || "Claim failed");
    }
  };

  // ----------------------------------------
  // RENDER
  // ----------------------------------------
  if (loading) {
    return (
      <>
        <h2 className="page-title">Community feed</h2>
        <p className="page-subtitle">Loading posts…</p>
      </>
    );
  }

  return (
    <>
      <h2 className="page-title">Community feed</h2>
      <p className="page-subtitle">
        Each post has a quality score that influences rewards.
      </p>

      {user && (
        <p className="page-subtitle">
          Logged in as <strong>{user.username}</strong>
        </p>
      )}

      {!user && (
        <p className="page-subtitle text-error">
          Not logged in. Login to vote and claim rewards.
        </p>
      )}

      {info && <p className="text-success">{info}</p>}
      {error && <p className="text-error">{error}</p>}

      {posts.length === 0 && <p>No posts yet.</p>}

      <div className="posts-list">
        {posts.map(post => (
          <div key={post.id} className="post-card">
            <div className="post-header">
              <div>
                <div className="post-title">
                  {post.title || "(No title)"}
                </div>
                <div className="post-meta">
                  by {post.username} • #{post.id}
                </div>
              </div>

              <span className="badge">
                score:{" "}
                {post.quality_score?.toFixed
                  ? post.quality_score.toFixed(2)
                  : post.quality_score}
              </span>
            </div>

            <div className="post-body">{post.body}</div>

            <div className="post-stats">
              <span>👍 {post.upvotes ?? 0}</span>
              <span>👎 {post.downvotes ?? 0}</span>
            </div>

            <div className="post-actions">
              <button
                className="btn"
                style={{
                  background: post.hasUpvoted ? "#6366f1" : undefined
                }}
                onClick={() => handleUpvote(post.id)}
                disabled={post.hasDownvoted}
              >
                {post.hasUpvoted ? "Upvoted" : "Upvote"}
              </button>

              <button
                className="btn"
                style={{
                  background: post.hasDownvoted ? "#6366f1" : undefined
                }}
                onClick={() => handleDownvote(post.id)}
                disabled={post.hasUpvoted}
              >
                {post.hasDownvoted ? "Downvoted" : "Downvote"}
              </button>

              {user && user.id === post.user_id && (
                <button
                  className="btn btn-primary"
                  onClick={() => handleClaim(post.id)}
                >
                  Claim reward
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
