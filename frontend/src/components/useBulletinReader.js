import { useEffect, useState } from 'react';
import { api } from '@/utils/api';
import { bulletinPostId } from '@/utils/bulletin.mjs';

export default function useBulletinReader() {
  const [postId, setPostId] = useState(null);
  const [readPost, setReadPost] = useState(null);

  // Shared links can open a post, but reading never changes the underlying URL.
  useEffect(() => {
    setPostId(bulletinPostId(window.location.hash));
  }, []);

  useEffect(() => {
    if (postId === null) return;
    let cancelled = false;
    api.bulletin.getContent(postId).then(({ title, content, platform }) => {
      if (!cancelled) setReadPost({ id: postId, title, content, platform });
    }).catch(() => {
      if (!cancelled) setPostId(null);
    });
    return () => { cancelled = true; };
  }, [postId]);

  const handleCloseRead = () => {
    setPostId(null);
    setReadPost(null);
  };

  return {
    readPost,
    readLoading: postId !== null && !readPost,
    handleRead: (post) => setPostId(post.id),
    handleCloseRead,
  };
}
