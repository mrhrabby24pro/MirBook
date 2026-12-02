import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Check,
  Heart,
  ImagePlus,
  MessageCircle,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  db,
  handleFirestoreError,
  OperationType,
  SCHEMA_LIMITS,
} from '../lib/firebase';
import { compressPostImage } from '../utils/imageUpload';
import { MemberBadges } from './MemberBadges';

export interface PostItem {
  id: string;
  authorUid: string;
  authorName: string;
  authorUsername: string;
  authorPhotoURL?: string;
  authorVerified: boolean;
  caption: string;
  imageURL?: string;
  likeCount: number;
  commentCount: number;
  createdAt: Timestamp | null;
}

interface PostCommentItem {
  id: string;
  authorUid: string;
  authorName: string;
  authorUsername: string;
  authorPhotoURL?: string;
  authorVerified: boolean;
  text: string;
  createdAt: Timestamp | null;
}

interface FeedViewProps {
  onViewProfile: (uid: string) => void;
}

function formatRelativeTime(ts: Timestamp | null): string {
  if (!ts) return 'Just now';
  const diffSec = Math.max(0, Math.round((Date.now() - ts.toMillis()) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(
    ts.toDate()
  );
}

export interface PostCardProps {
  post: PostItem;
  currentUid: string;
  isSuperAdmin: boolean;
  onViewProfile: (uid: string) => void;
}

export function PostCard({ post, currentUid, isSuperAdmin, onViewProfile }: PostCardProps) {
  const { profile } = useAuth();
  const [hasLiked, setHasLiked] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<PostCommentItem[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [, setBoundaryError] = useState<unknown>(null);

  useEffect(() => {
    const likeRef = doc(db, 'posts', post.id, 'likes', currentUid);
    const unsubscribe = onSnapshot(
      likeRef,
      (snap) => {
        setHasLiked(snap.exists());
      },
      (error) => {
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.GET, `posts/${post.id}/likes/${currentUid}`);
        });
      }
    );
    return unsubscribe;
  }, [post.id, currentUid]);

  useEffect(() => {
    if (!commentsOpen) return;
    setCommentsLoading(true);
    const commentsPath = `posts/${post.id}/comments`;
    const q = query(
      collection(db, 'posts', post.id, 'comments'),
      where('postId', '==', post.id)
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: PostCommentItem[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            authorUid: String(data.authorUid ?? ''),
            authorName: String(data.authorName ?? 'Member'),
            authorUsername: String(data.authorUsername ?? 'member'),
            authorPhotoURL: typeof data.authorPhotoURL === 'string' ? data.authorPhotoURL : undefined,
            authorVerified: Boolean(data.authorVerified),
            text: String(data.text ?? ''),
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
          };
        });
        list.sort(
          (a, b) => (a.createdAt?.toMillis() ?? Date.now()) - (b.createdAt?.toMillis() ?? Date.now())
        );
        setComments(list);
        setCommentsLoading(false);
      },
      (error) => {
        setCommentsLoading(false);
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.LIST, commentsPath);
        });
      }
    );
    return unsubscribe;
  }, [commentsOpen, post.id]);

  async function toggleLike() {
    if (!profile || likeBusy) return;
    setLikeBusy(true);
    const postRef = doc(db, 'posts', post.id);
    const likeRef = doc(db, 'posts', post.id, 'likes', currentUid);

    try {
      const batch = writeBatch(db);
      if (hasLiked) {
        batch.delete(likeRef);
        batch.update(postRef, {
          likeCount: Math.max(0, post.likeCount - 1),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(likeRef, {
          userId: currentUid,
          postId: post.id,
          createdAt: serverTimestamp(),
        });
        batch.update(postRef, {
          likeCount: post.likeCount + 1,
          updatedAt: serverTimestamp(),
        });
        if (post.authorUid !== currentUid) {
          const notifRef = doc(collection(db, 'notifications'));
          const safePhoto =
            profile.photoURL && profile.photoURL.length <= SCHEMA_LIMITS.PHOTO_URL_MAX
              ? profile.photoURL
              : undefined;
          const notifPayload: Record<string, unknown> = {
            recipientUid: post.authorUid,
            senderUid: currentUid,
            senderName: profile.fullName.slice(0, SCHEMA_LIMITS.FULL_NAME_MAX),
            senderUsername: profile.username.slice(0, SCHEMA_LIMITS.USERNAME_MAX),
            type: 'post_like',
            text: 'liked your post',
            targetId: post.id,
            isRead: false,
            createdAt: serverTimestamp(),
          };
          if (safePhoto) notifPayload.senderPhotoURL = safePhoto;
          batch.set(notifRef, notifPayload);
        }
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `posts/${post.id}`);
      }
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setLikeBusy(false);
    }
  }

  async function handleCommentSubmit(e: FormEvent) {
    e.preventDefault();
    if (!profile || commentBusy) return;
    const clean = commentText.trim();
    if (!clean || clean.length > SCHEMA_LIMITS.COMMENT_MAX) return;

    setCommentBusy(true);
    setCommentText('');

    const postRef = doc(db, 'posts', post.id);
    const commentRef = doc(collection(db, 'posts', post.id, 'comments'));
    const safePhoto =
      profile.photoURL && profile.photoURL.length <= SCHEMA_LIMITS.PHOTO_URL_MAX
        ? profile.photoURL
        : undefined;

    try {
      const batch = writeBatch(db);
      const commentPayload: Record<string, unknown> = {
        postId: post.id,
        authorUid: currentUid,
        authorName: profile.fullName.slice(0, SCHEMA_LIMITS.FULL_NAME_MAX),
        authorUsername: profile.username.slice(0, SCHEMA_LIMITS.USERNAME_MAX),
        authorVerified: profile.emailVerified,
        text: clean,
        createdAt: serverTimestamp(),
      };
      if (safePhoto) commentPayload.authorPhotoURL = safePhoto;

      batch.set(commentRef, commentPayload);
      batch.update(postRef, {
        commentCount: post.commentCount + 1,
        lastCommentId: commentRef.id,
        updatedAt: serverTimestamp(),
      });

      if (post.authorUid !== currentUid) {
        const notifRef = doc(collection(db, 'notifications'));
        const notifPayload: Record<string, unknown> = {
          recipientUid: post.authorUid,
          senderUid: currentUid,
          senderName: profile.fullName.slice(0, SCHEMA_LIMITS.FULL_NAME_MAX),
          senderUsername: profile.username.slice(0, SCHEMA_LIMITS.USERNAME_MAX),
          type: 'post_comment',
          text: `commented: "${clean.slice(0, 120)}"`.slice(0, SCHEMA_LIMITS.NOTIFICATION_TEXT_MAX),
          targetId: post.id,
          isRead: false,
          createdAt: serverTimestamp(),
        };
        if (safePhoto) notifPayload.senderPhotoURL = safePhoto;
        batch.set(notifRef, notifPayload);
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `posts/${post.id}/comments`);
      }
    } catch (err) {
      setCommentText(clean);
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setCommentBusy(false);
    }
  }

  async function handleDeletePost() {
    if (deleting) return;
    setDeleting(true);
    try {
      try {
        await deleteDoc(doc(db, 'posts', post.id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `posts/${post.id}`);
      }
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  const canDelete = isSuperAdmin || post.authorUid === currentUid;

  return (
    <article className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
      <div className="p-4 sm:p-5 flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => onViewProfile(post.authorUid)}
          className="flex items-center gap-3 min-w-0 text-left group"
        >
          {post.authorPhotoURL ? (
            <img
              src={post.authorPhotoURL}
              alt={post.authorName}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-cover border border-[#E4E6EB] shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-sm font-bold shrink-0">
              {post.authorName.charAt(0).toUpperCase()}
            </div>
          )}

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[15px] font-semibold text-[#050505] group-hover:underline truncate">
                {post.authorName}
              </span>
              <MemberBadges isActive emailVerified={post.authorVerified} />
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#65676B]">
              <span className="font-mono">@{post.authorUsername}</span>
              <span aria-hidden="true">·</span>
              <span>{formatRelativeTime(post.createdAt)}</span>
            </div>
          </div>
        </button>

        {canDelete &&
          (confirmDelete ? (
            <div className="inline-flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDeletePost()}
                className="min-h-[36px] px-2.5 py-1 text-xs font-semibold text-white bg-[#E41E3F] rounded-lg hover:bg-[#C81835] inline-flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(false)}
                aria-label="Cancel delete"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#65676B] hover:bg-[#F0F2F5]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="Delete post"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full text-[#65676B] hover:text-[#E41E3F] hover:bg-[#F0F2F5] transition-colors shrink-0"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          ))}
      </div>

      {post.caption && (
        <p className="px-4 sm:px-5 pb-3.5 text-[15px] text-[#050505] whitespace-pre-wrap break-words leading-relaxed">
          {post.caption}
        </p>
      )}

      {post.imageURL && (
        <div className="bg-[#F0F2F5] border-y border-[#E4E6EB]">
          <img
            src={post.imageURL}
            alt={`Post by ${post.authorName}`}
            referrerPolicy="no-referrer"
            className="w-full max-h-[460px] object-cover"
          />
        </div>
      )}

      {/* Actions Bar */}
      <div className="px-3 sm:px-4 py-1.5 grid grid-cols-2 gap-1 border-t border-[#E4E6EB]">
        <button
          type="button"
          disabled={likeBusy}
          onClick={() => void toggleLike()}
          className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
            hasLiked
              ? 'bg-[#E7F3FF] text-[#1877F2]'
              : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          <Heart className="w-4 h-4" fill={hasLiked ? 'currentColor' : 'none'} />
          <span className="font-mono tabular-nums">{post.likeCount}</span>
          <span>{post.likeCount === 1 ? 'Like' : 'Likes'}</span>
        </button>

        <button
          type="button"
          onClick={() => setCommentsOpen((prev) => !prev)}
          className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
            commentsOpen
              ? 'bg-[#E7F3FF] text-[#1877F2]'
              : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          <MessageCircle className="w-4 h-4" />
          <span className="font-mono tabular-nums">{post.commentCount}</span>
          <span>{post.commentCount === 1 ? 'Comment' : 'Comments'}</span>
        </button>
      </div>

      {/* Expandable Comments */}
      {commentsOpen && (
        <div className="px-4 sm:px-5 py-3.5 bg-white border-t border-[#E4E6EB] space-y-3">
          {commentsLoading ? (
            <p className="text-xs text-[#65676B]">Loading comments...</p>
          ) : comments.length === 0 ? (
            <p className="text-xs text-[#65676B]">No comments yet. Be the first to reply.</p>
          ) : (
            <ul className="space-y-2.5">
              {comments.map((comment) => (
                <li key={comment.id} className="flex items-start gap-2">
                  <button
                    type="button"
                    onClick={() => onViewProfile(comment.authorUid)}
                    className="shrink-0 mt-0.5"
                    aria-label={`View ${comment.authorName}'s profile`}
                  >
                    {comment.authorPhotoURL ? (
                      <img
                        src={comment.authorPhotoURL}
                        alt={comment.authorName}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-full object-cover border border-[#E4E6EB]"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-xs font-bold">
                        {comment.authorName.charAt(0).toUpperCase()}
                      </div>
                    )}
                  </button>
                  <div className="flex-1 min-w-0 bg-[#F0F2F5] rounded-2xl px-3.5 py-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onViewProfile(comment.authorUid)}
                        className="text-xs font-semibold text-[#050505] hover:underline"
                      >
                        {comment.authorName}
                      </button>
                      <MemberBadges isActive emailVerified={comment.authorVerified} />
                      <span className="text-[11px] text-[#65676B]">
                        {formatRelativeTime(comment.createdAt)}
                      </span>
                    </div>
                    <p className="text-[13px] text-[#050505] mt-0.5 break-words leading-relaxed">
                      {comment.text}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={(e) => void handleCommentSubmit(e)} className="flex items-center gap-2 pt-1">
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.COMMENT_MAX}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Write a comment..."
              aria-label="Write a comment"
              className="flex-1 min-h-[40px] px-4 py-1.5 text-xs sm:text-sm bg-[#F0F2F5] border border-transparent rounded-full text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:bg-white focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20"
            />
            <button
              type="submit"
              disabled={commentBusy || !commentText.trim()}
              aria-label="Post comment"
              className="min-h-[40px] px-4 py-1.5 text-xs font-semibold text-white bg-[#1877F2] rounded-full hover:bg-[#166FE5] disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Reply</span>
            </button>
          </form>
        </div>
      )}
    </article>
  );
}

export function FeedView({ onViewProfile }: FeedViewProps) {
  const { user, profile, authReady, profileReady, isSuperAdmin } = useAuth();
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [caption, setCaption] = useState('');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [, setBoundaryError] = useState<unknown>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!authReady || !profileReady || !user || !profile) return;

    const postsQuery = query(collection(db, 'posts'), where('isPublic', '==', true));
    const unsubscribe = onSnapshot(
      postsQuery,
      (snapshot) => {
        const list: PostItem[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            authorUid: String(data.authorUid ?? ''),
            authorName: String(data.authorName ?? 'Member'),
            authorUsername: String(data.authorUsername ?? 'member'),
            authorPhotoURL: typeof data.authorPhotoURL === 'string' ? data.authorPhotoURL : undefined,
            authorVerified: Boolean(data.authorVerified),
            caption: String(data.caption ?? ''),
            imageURL: typeof data.imageURL === 'string' ? data.imageURL : undefined,
            likeCount: typeof data.likeCount === 'number' ? data.likeCount : 0,
            commentCount: typeof data.commentCount === 'number' ? data.commentCount : 0,
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
          };
        });
        list.sort(
          (a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now())
        );
        setPosts(list);
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.LIST, 'posts');
        });
      }
    );

    return unsubscribe;
  }, [authReady, profileReady, user, profile]);

  async function handleImagePick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setComposerError(null);
    try {
      const compressed = await compressPostImage(file);
      setSelectedImage(compressed);
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Unable to process image.');
    }
  }

  async function handleCreatePost(e: FormEvent) {
    e.preventDefault();
    if (!user || !profile || posting) return;

    const cleanCaption = caption.trim();
    if (!cleanCaption && !selectedImage) {
      setComposerError('Write something or attach a photo to post.');
      return;
    }

    if (cleanCaption.length > SCHEMA_LIMITS.POST_CAPTION_MAX) {
      setComposerError(`Post text cannot exceed ${SCHEMA_LIMITS.POST_CAPTION_MAX} characters.`);
      return;
    }

    setComposerError(null);
    setPosting(true);

    const postRef = doc(collection(db, 'posts'));
    const safePhoto =
      profile.photoURL && profile.photoURL.length <= SCHEMA_LIMITS.PHOTO_URL_MAX
        ? profile.photoURL
        : undefined;

    const payload: Record<string, unknown> = {
      authorUid: user.uid,
      authorName: profile.fullName.slice(0, SCHEMA_LIMITS.FULL_NAME_MAX),
      authorUsername: profile.username.slice(0, SCHEMA_LIMITS.USERNAME_MAX),
      authorVerified: profile.emailVerified,
      caption: cleanCaption,
      likeCount: 0,
      commentCount: 0,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (safePhoto) payload.authorPhotoURL = safePhoto;
    if (selectedImage) payload.imageURL = selectedImage;

    try {
      const batch = writeBatch(db);
      batch.set(postRef, payload);
      try {
        await batch.commit();
        setCaption('');
        setSelectedImage(null);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'posts');
      }
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setPosting(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      {/* Create Post Composer */}
      <section className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5">
        <form onSubmit={(e) => void handleCreatePost(e)} className="space-y-3">
          <div className="flex items-start gap-3">
            {profile?.photoURL || user?.photoURL ? (
              <img
                src={profile?.photoURL || user?.photoURL || ''}
                alt={profile?.fullName || 'Your avatar'}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full object-cover border border-[#E4E6EB] shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-sm font-bold shrink-0">
                {(profile?.fullName || 'M').charAt(0).toUpperCase()}
              </div>
            )}

            <textarea
              rows={2}
              maxLength={SCHEMA_LIMITS.POST_CAPTION_MAX}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder={`What's on your mind, ${profile?.fullName.split(' ')[0] ?? 'friend'}?`}
              aria-label="Create a post"
              className="flex-1 px-4 py-2.5 text-sm bg-[#F0F2F5] border border-transparent rounded-2xl text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:bg-white focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20 resize-y"
            />
          </div>

          {selectedImage && (
            <div className="relative rounded-xl overflow-hidden border border-[#E4E6EB] bg-[#F0F2F5]">
              <img
                src={selectedImage}
                alt="Selected upload preview"
                className="w-full max-h-72 object-cover"
              />
              <button
                type="button"
                onClick={() => setSelectedImage(null)}
                aria-label="Remove selected photo"
                className="absolute top-2.5 right-2.5 min-h-[36px] min-w-[36px] rounded-full bg-[#050505]/70 text-white flex items-center justify-center hover:bg-[#050505]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {composerError && (
            <p role="alert" className="text-xs text-[#E41E3F]">
              {composerError}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#E4E6EB]">
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handleImagePick(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#65676B] bg-transparent rounded-lg hover:bg-[#F0F2F5] inline-flex items-center gap-2 transition-colors"
              >
                <ImagePlus className="w-5 h-5 text-[#45BD62]" />
                <span>Photo</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={posting || (!caption.trim() && !selectedImage)}
              className="min-h-[40px] px-5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {posting ? 'Posting...' : 'Publish Post'}
            </button>
          </div>
        </form>
      </section>

      {/* Posts List */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="bg-white border border-[#E4E6EB] rounded-xl p-5 space-y-3 shadow-[0_1px_2px_rgba(0,0,0,0.08)]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#E4E6EB] animate-pulse" />
                <div className="space-y-1.5">
                  <div className="h-3.5 w-32 bg-[#E4E6EB] rounded animate-pulse" />
                  <div className="h-3 w-20 bg-[#F0F2F5] rounded animate-pulse" />
                </div>
              </div>
              <div className="h-24 w-full bg-[#F0F2F5] rounded-xl animate-pulse" />
            </div>
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] px-6 py-14 text-center">
          <p className="text-sm font-semibold text-[#050505]">No posts yet</p>
          <p className="text-xs text-[#65676B] mt-1">
            Publish the first text or photo post for everyone on MirBook to see.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              currentUid={user?.uid ?? ''}
              isSuperAdmin={isSuperAdmin}
              onViewProfile={onViewProfile}
            />
          ))}
        </div>
      )}
    </div>
  );
}
