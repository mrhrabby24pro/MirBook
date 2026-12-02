import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  collection,
  onSnapshot,
  query,
  Timestamp,
  where,
} from 'firebase/firestore';
import {
  Camera,
  Check,
  Clock,
  Eye,
  LogOut,
  MailCheck,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  db,
  handleFirestoreError,
  OperationType,
  SCHEMA_LIMITS,
} from '../lib/firebase';
import { formatDuration } from '../utils/audioRecorder';
import { compressAvatarImage } from '../utils/imageUpload';
import { MemberBadges } from './MemberBadges';
import { PWAInstallButton } from './PWAInstallButton';

interface ProfileVisitItem {
  id: string;
  visitorUid: string;
  visitorName: string;
  visitorUsername: string;
  visitorPhotoURL?: string;
  visitorVerified: boolean;
  durationSeconds: number;
  createdAt: Timestamp | null;
}

interface AccountViewProps {
  onViewProfile: (uid: string) => void;
}

function formatVisitTime(ts: Timestamp | null): string {
  if (!ts) return 'Just now';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(ts.toDate());
}

export function AccountView({ onViewProfile }: AccountViewProps) {
  const {
    user,
    profile,
    isSuperAdmin,
    updateProfileDetails,
    sendVerificationEmail,
    refreshVerificationStatus,
    signOut,
  } = useAuth();

  const [fullName, setFullName] = useState(profile?.fullName ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [location, setLocation] = useState(profile?.location ?? '');
  const [website, setWebsite] = useState(profile?.website ?? '');
  const [pendingPhoto, setPendingPhoto] = useState<string | null | undefined>(undefined);

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);
  const [visitors, setVisitors] = useState<ProfileVisitItem[]>([]);
  const [visitorsLoading, setVisitorsLoading] = useState(true);
  const [, setBoundaryError] = useState<unknown>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.fullName ?? '');
    setBio(profile.bio ?? '');
    setPhone(profile.phone ?? '');
    setLocation(profile.location ?? '');
    setWebsite(profile.website ?? '');
    setPendingPhoto(undefined);
  }, [profile]);

  // Real-time Profile Visitors list with visit duration
  useEffect(() => {
    if (!user) return;
    const visitsQuery = query(
      collection(db, 'profileVisits'),
      where('profileUid', '==', user.uid)
    );
    const unsubscribe = onSnapshot(
      visitsQuery,
      (snapshot) => {
        const list: ProfileVisitItem[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            visitorUid: String(data.visitorUid ?? ''),
            visitorName: String(data.visitorName ?? 'Member'),
            visitorUsername: String(data.visitorUsername ?? 'member'),
            visitorPhotoURL:
              typeof data.visitorPhotoURL === 'string' ? data.visitorPhotoURL : undefined,
            visitorVerified: Boolean(data.visitorVerified),
            durationSeconds:
              typeof data.durationSeconds === 'number' ? data.durationSeconds : 0,
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
          };
        });
        list.sort(
          (a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now())
        );
        setVisitors(list);
        setVisitorsLoading(false);
      },
      (error) => {
        setVisitorsLoading(false);
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.LIST, 'profileVisits');
        });
      }
    );
    return unsubscribe;
  }, [user]);

  const previewAvatar =
    pendingPhoto === null
      ? undefined
      : typeof pendingPhoto === 'string'
        ? pendingPhoto
        : profile?.photoURL || user?.photoURL || undefined;

  async function handleImageSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    try {
      const compressed = await compressAvatarImage(file);
      setPendingPhoto(compressed);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to process image.');
    }
  }

  async function handleProfileSave(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setSavedNotice(false);
    setSaving(true);

    try {
      await updateProfileDetails({
        fullName,
        bio,
        phone,
        location,
        website,
        photoURL: pendingPhoto,
      });
      setPendingPhoto(undefined);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendVerification() {
    setVerifyMessage(null);
    setVerifyBusy(true);
    try {
      await sendVerificationEmail();
      setVerifyMessage('Verification email sent. Check your inbox, then click Check Status.');
    } catch (err) {
      setVerifyMessage(err instanceof Error ? err.message : 'Unable to send verification email.');
    } finally {
      setVerifyBusy(false);
    }
  }

  async function handleRefreshVerification() {
    setVerifyMessage(null);
    setVerifyBusy(true);
    try {
      const verified = await refreshVerificationStatus();
      setVerifyMessage(
        verified
          ? 'Email verified! Your verified badge is now active.'
          : 'Email is not verified yet. Open the link in your inbox and try again.'
      );
    } catch (err) {
      setVerifyMessage(err instanceof Error ? err.message : 'Unable to check verification status.');
    } finally {
      setVerifyBusy(false);
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
        {/* Top Profile Summary */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100">
          <div className="flex items-center gap-4 min-w-0">
            {previewAvatar ? (
              <img
                src={previewAvatar}
                alt={profile?.fullName || 'Profile avatar'}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-slate-900 text-white flex items-center justify-center text-lg font-semibold shrink-0">
                {(profile?.fullName || user?.email || 'M').charAt(0).toUpperCase()}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-semibold text-slate-900 truncate">
                  {profile?.fullName || user?.displayName || 'MirBook User'}
                </h2>
                <MemberBadges
                  isActive={profile?.status === 'active'}
                  emailVerified={Boolean(profile?.emailVerified)}
                  size="md"
                  showLabels
                />
              </div>
              <p className="text-xs font-mono text-slate-500 mt-0.5">
                @{profile?.username || 'user'} · {isSuperAdmin ? 'Super Admin' : 'Member'}
              </p>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                {profile?.email || user?.email}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>

        {/* Profile Image Controls */}
        <div className="pt-6 pb-6 border-b border-slate-100 flex flex-wrap items-center gap-3">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleImageSelected(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors"
          >
            <Camera className="w-4 h-4" />
            <span>Upload Profile Photo</span>
          </button>
          {previewAvatar && (
            <button
              type="button"
              onClick={() => setPendingPhoto(null)}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl hover:bg-red-100 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove Photo</span>
            </button>
          )}
          <span className="text-xs text-slate-500">
            Save changes below to apply your updated photo.
          </span>
        </div>

        {/* Editable Profile Form (Everything except Username & Password) */}
        <form onSubmit={(e) => void handleProfileSave(e)} className="pt-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="locked-username" className="block text-sm font-medium text-slate-700 mb-1.5">
                Username (Locked)
              </label>
              <input
                id="locked-username"
                type="text"
                readOnly
                disabled
                value={`@${profile?.username ?? ''}`}
                className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono bg-slate-100 border border-slate-200 rounded-xl text-slate-500 cursor-not-allowed"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="full-name-input" className="text-sm font-medium text-slate-700">
                  Full Name
                </label>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {fullName.trim().length}/{SCHEMA_LIMITS.FULL_NAME_MAX}
                </span>
              </div>
              <input
                id="full-name-input"
                type="text"
                required
                maxLength={SCHEMA_LIMITS.FULL_NAME_MAX}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="bio-input" className="text-sm font-medium text-slate-700">
                Bio
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {bio.trim().length}/{SCHEMA_LIMITS.BIO_MAX}
              </span>
            </div>
            <textarea
              id="bio-input"
              rows={3}
              maxLength={SCHEMA_LIMITS.BIO_MAX}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Write a short bio visible on your member profile"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent resize-y"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="phone-input" className="block text-sm font-medium text-slate-700 mb-1.5">
                Phone (Private)
              </label>
              <input
                id="phone-input"
                type="tel"
                maxLength={SCHEMA_LIMITS.PHONE_MAX}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+880..."
                className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
              />
            </div>

            <div>
              <label htmlFor="location-input" className="block text-sm font-medium text-slate-700 mb-1.5">
                Location
              </label>
              <input
                id="location-input"
                type="text"
                maxLength={SCHEMA_LIMITS.LOCATION_MAX}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="City, Country"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
              />
            </div>

            <div>
              <label htmlFor="website-input" className="block text-sm font-medium text-slate-700 mb-1.5">
                Website
              </label>
              <input
                id="website-input"
                type="text"
                maxLength={SCHEMA_LIMITS.WEBSITE_MAX}
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://..."
                className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
              />
            </div>
          </div>

          {errorMessage && (
            <p role="alert" className="text-xs text-red-600">
              {errorMessage}
            </p>
          )}

          <div className="flex items-center justify-between gap-4 pt-2">
            <p className="text-xs text-slate-500">
              Username and password cannot be changed from profile settings.
            </p>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 text-sm font-medium text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {savedNotice ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Profile Saved</span>
                </>
              ) : (
                <span>{saving ? 'Saving...' : 'Save Profile'}</span>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Profile Visitors Log */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">Profile Visitors</h3>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {visitors.length} {visitors.length === 1 ? 'visit' : 'visits'}
          </span>
        </div>

        {visitorsLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : visitors.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            No one has visited your profile yet. When another member opens your profile, their name
            and visit duration will appear here.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visitors.map((visit) => (
              <li key={visit.id}>
                <button
                  type="button"
                  onClick={() => onViewProfile(visit.visitorUid)}
                  className="w-full text-left px-6 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {visit.visitorPhotoURL ? (
                      <img
                        src={visit.visitorPhotoURL}
                        alt={visit.visitorName}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-slate-900 text-white flex items-center justify-center text-xs font-semibold shrink-0">
                        {visit.visitorName.charAt(0).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {visit.visitorName}
                        </span>
                        <MemberBadges isActive emailVerified={visit.visitorVerified} />
                      </div>
                      <p className="text-xs font-mono text-slate-500 truncate">
                        @{visit.visitorUsername} · {formatVisitTime(visit.createdAt)}
                      </p>
                    </div>
                  </div>

                  <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-slate-700 whitespace-nowrap shrink-0">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>{formatDuration(visit.durationSeconds)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Email Verification Section for Verified Badge */}
      {!profile?.emailVerified && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Verify Email for Verified Badge</h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            Verify <span className="font-mono text-slate-800">{profile?.email || user?.email}</span>{' '}
            to display a blue Verified Badge next to your name across MirBook.
          </p>

          {verifyMessage && (
            <p className="text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-xl px-3.5 py-2.5">
              {verifyMessage}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={verifyBusy}
              onClick={() => void handleSendVerification()}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              <MailCheck className="w-4 h-4" />
              <span>Send Verification Email</span>
            </button>
            <button
              type="button"
              disabled={verifyBusy}
              onClick={() => void handleRefreshVerification()}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Check Status</span>
            </button>
          </div>
        </section>
      )}

      <PWAInstallButton variant="card" />
    </div>
  );
}
