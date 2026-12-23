import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  BadgeCheck,
  ExternalLink,
  Loader2,
  MessageSquarePlus,
  Star,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { camelize } from '../lib/mappers';
import { formatDateTimeIST, makeId } from '../lib/bookingEngine';
import { buildGoogleMapsDirectionsUrl, hasGoogleMapsKey, isQuotaError } from '../lib/mapsUtils';
import { useAuth } from '../context/AuthContext';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Progress } from './ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Textarea } from './ui/textarea';
import type { Clinic, ClinicReview } from '../types/clinicq';

interface GoogleReviewItem {
  rating: number;
  text: string;
  relativeTime: string;
  authorName: string;
  authorUri?: string;
  authorPhotoUri?: string;
}

interface GooglePlaceReviewsState {
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  reviews: GoogleReviewItem[];
}

function StarRow({
  rating,
  size = 'sm',
}: {
  rating: number;
  size?: 'sm' | 'md';
}) {
  const dim = size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`${dim} ${
            n <= Math.round(rating)
              ? 'fill-amber-400 text-amber-400'
              : 'text-muted-foreground/30'
          }`}
        />
      ))}
    </span>
  );
}

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  return (
    e.code === '42P01' ||
    e.code === 'PGRST205' ||
    Boolean(e.message && e.message.includes('clinic_reviews'))
  );
}

function GoogleReviewsLivePanel({
  clinic,
  onSummaryLoaded,
}: {
  clinic: Clinic;
  onSummaryLoaded?: (summary: { rating?: number; count?: number }) => void;
}) {
  const placesLib = useMapsLibrary('places');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [data, setData] = useState<GooglePlaceReviewsState | null>(null);

  useEffect(() => {
    if (!clinic.placeId || !placesLib) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg('');

    const place = new placesLib.Place({ id: clinic.placeId });
    place
      .fetchFields({
        fields: ['displayName', 'rating', 'userRatingCount', 'reviews', 'googleMapsURI'],
      })
      .then(() => {
        if (cancelled) return;
        const rawReviews = place.reviews ?? [];
        const mapped: GoogleReviewItem[] = rawReviews.map((r) => ({
          rating: typeof r.rating === 'number' ? r.rating : 0,
          text: r.text || '',
          relativeTime: r.relativePublishTimeDescription || '',
          authorName: r.authorAttribution?.displayName || 'Google User',
          authorUri: r.authorAttribution?.uri || undefined,
          authorPhotoUri: r.authorAttribution?.photoURI || undefined,
        }));
        const next: GooglePlaceReviewsState = {
          rating: typeof place.rating === 'number' ? place.rating : undefined,
          userRatingCount:
            typeof place.userRatingCount === 'number' ? place.userRatingCount : undefined,
          googleMapsUri: place.googleMapsURI || undefined,
          reviews: mapped,
        };
        setData(next);
        onSummaryLoaded?.({ rating: next.rating, count: next.userRatingCount });
      })
      .catch((err) => {
        if (cancelled) return;
        isQuotaError(err);
        setErrorMsg('Unable to load live Google reviews right now. You can still view them on Google Maps.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [clinic.placeId, placesLib, onSummaryLoaded]);

  const mapsLink = data?.googleMapsUri || buildGoogleMapsDirectionsUrl(clinic);

  if (!clinic.placeId) {
    return (
      <Card className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-foreground">
            Google Place ID not linked yet
          </p>
          <p className="text-xs text-muted-foreground max-w-xl">
            Clinic admins can link this clinic&apos;s Google Maps listing in Clinic Settings to
            show live Google ratings and reviews here.
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="shrink-0">
          <a href={mapsLink} target="_blank" rel="noopener noreferrer">
            View on Google Maps
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </Button>
      </Card>
    );
  }

  if (loading) {
    return (
      <Card className="p-8 flex items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin text-primary" />
        Loading live reviews from Google Maps...
      </Card>
    );
  }

  if (errorMsg) {
    return (
      <Card className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <p className="text-xs text-muted-foreground">{errorMsg}</p>
        <Button asChild variant="outline" size="sm" className="shrink-0">
          <a href={mapsLink} target="_blank" rel="noopener noreferrer">
            Open Google Reviews
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <Card className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {typeof data?.rating === 'number' ? (
            <>
              <div className="text-3xl font-display font-bold font-mono tabular-nums text-foreground">
                {data.rating.toFixed(1)}
              </div>
              <div className="space-y-1">
                <StarRow rating={data.rating} size="md" />
                <p className="text-xs text-muted-foreground">
                  {typeof data.userRatingCount === 'number'
                    ? `${data.userRatingCount.toLocaleString('en-IN')} reviews on Google Maps`
                    : 'Live rating from Google Maps'}
                </p>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No Google ratings found for this place yet.</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[11px] font-medium text-muted-foreground">
            Powered by Google Maps
          </span>
          <Button asChild variant="outline" size="sm">
            <a href={mapsLink} target="_blank" rel="noopener noreferrer">
              Write / See All on Google
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </Button>
        </div>
      </Card>

      {data && data.reviews.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.reviews.map((rev, idx) => (
            <Card key={`${rev.authorName}-${idx}`} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {rev.authorPhotoUri ? (
                    <img
                      src={rev.authorPhotoUri}
                      alt={rev.authorName}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full object-cover border border-border shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-secondary text-secondary-foreground font-semibold text-xs flex items-center justify-center shrink-0">
                      {rev.authorName.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    {rev.authorUri ? (
                      <a
                        href={rev.authorUri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-semibold text-foreground hover:text-primary hover:underline truncate block"
                      >
                        {rev.authorName}
                      </a>
                    ) : (
                      <p className="text-sm font-semibold text-foreground truncate">
                        {rev.authorName}
                      </p>
                    )}
                    {rev.relativeTime && (
                      <p className="text-[11px] text-muted-foreground">{rev.relativeTime}</p>
                    )}
                  </div>
                </div>
                <StarRow rating={rev.rating} />
              </div>
              {rev.text ? (
                <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-line">
                  {rev.text}
                </p>
              ) : (
                <p className="text-xs italic text-muted-foreground">Rating submitted without text.</p>
              )}
            </Card>
          ))}
        </div>
      ) : (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          No written Google reviews returned yet for this listing.
        </Card>
      )}
    </div>
  );
}

export function ClinicReviewsSection({ clinic }: { clinic: Clinic }) {
  const { user, profile, signInWithGoogle } = useAuth();
  const [reviews, setReviews] = useState<ClinicReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);

  const [googleSummary, setGoogleSummary] = useState<{ rating?: number; count?: number }>({});

  const [formOpen, setFormOpen] = useState(false);
  const [draftRating, setDraftRating] = useState(5);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftComment, setDraftComment] = useState('');
  const [saving, setSaving] = useState(false);

  const loadReviews = useCallback(async () => {
    setLoadingReviews(true);
    setTableMissing(false);
    try {
      const { data, error } = await supabase
        .from('clinic_reviews')
        .select('*')
        .eq('clinic_id', clinic.id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) {
        if (isMissingTableError(error)) {
          setTableMissing(true);
          setReviews([]);
          return;
        }
        throw error;
      }
      setReviews(camelize<ClinicReview[]>(data ?? []));
    } catch (err) {
      console.error('Failed to load clinic reviews:', err);
    } finally {
      setLoadingReviews(false);
    }
  }, [clinic.id]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  const myReview = useMemo(
    () => (user ? reviews.find((r) => r.userId === user.uid) ?? null : null),
    [reviews, user]
  );

  const stats = useMemo(() => {
    const count = reviews.length;
    if (count === 0) {
      return {
        avg: 0,
        count: 0,
        buckets: [5, 4, 3, 2, 1].map((s) => ({ stars: s, count: 0, pct: 0 })),
      };
    }
    const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
    const buckets = [5, 4, 3, 2, 1].map((stars) => {
      const c = reviews.filter((r) => r.rating === stars).length;
      return { stars, count: c, pct: Math.round((c / count) * 100) };
    });
    return { avg: sum / count, count, buckets };
  }, [reviews]);

  const handleOpenComposer = () => {
    if (myReview) {
      setDraftRating(myReview.rating);
      setDraftTitle(myReview.title || '');
      setDraftComment(myReview.comment);
    } else {
      setDraftRating(5);
      setDraftTitle('');
      setDraftComment('');
    }
    setFormOpen(true);
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      await signInWithGoogle({ portalMode: 'patient' });
      return;
    }
    const trimmedComment = draftComment.trim();
    if (!trimmedComment) {
      toast.error('Please write a short comment about your experience.');
      return;
    }

    setSaving(true);
    try {
      const authorName = (profile?.fullName || user.displayName || 'Patient').trim();
      if (myReview) {
        const { error } = await supabase
          .from('clinic_reviews')
          .update({
            rating: draftRating,
            title: draftTitle.trim(),
            comment: trimmedComment,
            author_name: authorName,
          })
          .eq('id', myReview.id);
        if (error) throw error;
        toast.success('Your review has been updated.');
      } else {
        const { error } = await supabase.from('clinic_reviews').insert({
          id: makeId('rev'),
          clinic_id: clinic.id,
          user_id: user.uid,
          author_name: authorName,
          rating: draftRating,
          title: draftTitle.trim(),
          comment: trimmedComment,
        });
        if (error) throw error;
        toast.success('Thank you! Your review is now live.');
      }
      setFormOpen(false);
      await loadReviews();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save review.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    setSaving(true);
    try {
      const { error } = await supabase.from('clinic_reviews').delete().eq('id', reviewId);
      if (error) throw error;
      toast.success('Review removed.');
      setFormOpen(false);
      await loadReviews();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete review.');
    } finally {
      setSaving(false);
    }
  };

  const mapsFallbackUrl = buildGoogleMapsDirectionsUrl(clinic);

  return (
    <section className="space-y-5 pt-4 border-t border-border">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary mb-1">
            Patient Feedback
          </p>
          <h2 className="font-display text-2xl font-bold text-foreground tracking-tight">
            Reviews &amp; Ratings
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Compare verified GetMyDoctor patient experiences with live Google Maps reviews.
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          onClick={() => {
            if (!user) {
              void signInWithGoogle({ portalMode: 'patient' });
            } else {
              handleOpenComposer();
            }
          }}
          disabled={tableMissing}
        >
          <MessageSquarePlus className="w-4 h-4" />
          {myReview ? 'Edit Your Review' : user ? 'Write a Review' : 'Sign In to Review'}
        </Button>
      </div>

      <Tabs defaultValue="patient" className="space-y-5">
        <TabsList>
          <TabsTrigger value="patient">
            Patient Reviews ({stats.count})
          </TabsTrigger>
          <TabsTrigger value="google">
            Google Reviews
            {typeof googleSummary.rating === 'number'
              ? ` (${googleSummary.rating.toFixed(1)}★)`
              : ''}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="patient" className="space-y-5">
          {tableMissing && (
            <Card className="p-5 border-warning/30 bg-warning/5 text-xs text-foreground">
              Patient reviews database table is not active yet. Run migration{' '}
              <span className="font-mono font-semibold">0007_clinic_reviews.sql</span> in your
              Supabase SQL Editor to enable patient reviews.
            </Card>
          )}

          {/* Review Composer */}
          {formOpen && !tableMissing && (
            <Card className="p-6 shadow-soft">
              <form onSubmit={handleSubmitReview} className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-foreground">
                    {myReview ? 'Update your review' : `Share your experience at ${clinic.name}`}
                  </h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setFormOpen(false)}
                  >
                    Cancel
                  </Button>
                </div>

                <div className="space-y-1.5">
                  <Label>Your Rating *</Label>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setDraftRating(star)}
                        aria-label={`Rate ${star} star${star > 1 ? 's' : ''}`}
                        className="p-1 rounded-lg hover:bg-muted cursor-pointer transition-colors"
                      >
                        <Star
                          className={`w-6 h-6 ${
                            star <= draftRating
                              ? 'fill-amber-400 text-amber-400'
                              : 'text-muted-foreground/35'
                          }`}
                        />
                      </button>
                    ))}
                    <span className="text-xs font-mono font-semibold text-muted-foreground ml-2">
                      {draftRating}/5
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="review-title">Title (optional)</Label>
                  <Input
                    id="review-title"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="e.g., Short wait time and caring doctor"
                    maxLength={120}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="review-comment">Your Review *</Label>
                  <Textarea
                    id="review-comment"
                    required
                    rows={4}
                    value={draftComment}
                    onChange={(e) => setDraftComment(e.target.value)}
                    placeholder="Tell other patients about wait time, staff friendliness, consultation clarity, or cleanliness..."
                    maxLength={1500}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  {myReview ? (
                    <Button
                      type="button"
                      variant="outline-destructive"
                      size="sm"
                      disabled={saving}
                      onClick={() => handleDeleteReview(myReview.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Review
                    </Button>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">
                      Completed visits are automatically badged as Verified Visit.
                    </span>
                  )}

                  <Button type="submit" size="sm" disabled={saving}>
                    {saving ? 'Saving...' : myReview ? 'Update Review' : 'Post Review'}
                  </Button>
                </div>
              </form>
            </Card>
          )}

          {/* Summary Card */}
          <Card className="p-6 grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
            <div className="sm:col-span-4 text-center sm:text-left sm:border-r sm:border-border sm:pr-6 space-y-1.5">
              <p className="text-4xl font-display font-bold font-mono tabular-nums text-foreground">
                {stats.count > 0 ? stats.avg.toFixed(1) : '—'}
              </p>
              <StarRow rating={stats.avg} size="md" />
              <p className="text-xs text-muted-foreground">
                {stats.count === 0
                  ? 'No patient reviews yet'
                  : `Based on ${stats.count} ${stats.count === 1 ? 'review' : 'reviews'} on GetMyDoctor`}
              </p>
            </div>
            <div className="sm:col-span-8 space-y-2">
              {stats.buckets.map((b) => (
                <div key={b.stars} className="flex items-center gap-3 text-xs">
                  <span className="w-7 font-mono font-semibold text-foreground shrink-0">
                    {b.stars}★
                  </span>
                  <Progress value={b.pct} className="h-2 flex-1" />
                  <span className="w-8 text-right font-mono tabular-nums text-muted-foreground shrink-0">
                    {b.count}
                  </span>
                </div>
              ))}
            </div>
          </Card>

          {/* Reviews List */}
          {loadingReviews ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[1, 2].map((i) => (
                <div key={i} className="h-28 rounded-2xl bg-card border border-border animate-pulse" />
              ))}
            </div>
          ) : reviews.length === 0 ? (
            <Card className="p-8 text-center space-y-2">
              <p className="font-display text-base font-semibold text-foreground">
                Be the first patient to review {clinic.name}
              </p>
              <p className="text-xs text-muted-foreground">
                Share how your visit went to help others choose the right clinic.
              </p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {reviews.map((rev) => (
                <Card key={rev.id} className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-foreground truncate">
                          {rev.authorName}
                        </p>
                        {rev.isVerifiedVisit && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-success">
                            <BadgeCheck className="w-3.5 h-3.5" />
                            Verified Visit
                          </span>
                        )}
                      </div>
                      {rev.createdAt && (
                        <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
                          {formatDateTimeIST(rev.createdAt)}
                        </p>
                      )}
                    </div>
                    <StarRow rating={rev.rating} />
                  </div>
                  {rev.title && (
                    <p className="text-sm font-semibold text-foreground">{rev.title}</p>
                  )}
                  <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-line">
                    {rev.comment}
                  </p>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="google">
          {hasGoogleMapsKey() ? (
            <GoogleReviewsLivePanel clinic={clinic} onSummaryLoaded={setGoogleSummary} />
          ) : (
            <Card className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-xs text-muted-foreground">
                Live Google Reviews require <span className="font-mono">VITE_GOOGLE_MAPS_API_KEY</span>{' '}
                to be configured. You can still view or add reviews directly on Google Maps.
              </p>
              <Button asChild variant="outline" size="sm" className="shrink-0">
                <a href={mapsFallbackUrl} target="_blank" rel="noopener noreferrer">
                  Open Google Reviews
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </Button>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </section>
  );
}
