import { useRef, useState } from 'react';
import { Check, Sparkles, Upload, UserCircle2, X } from 'lucide-react';
import {
  DOCTOR_PORTRAIT_OPTIONS,
  getDoctorInitials,
  INITIALS_AVATAR_STYLES,
  isInitialsAvatarKey,
} from '../lib/assets';
import { DoctorAvatar } from './DoctorAvatar';

interface DoctorAvatarPickerProps {
  doctorName: string;
  photoKey: string;
  photoUrl: string;
  onChange: (next: { photoKey: string; photoUrl: string }) => void;
}

type PickerTab = 'portraits' | 'avatars' | 'upload';

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Selected file is not a valid image.'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Unable to process image in this browser.'));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function DoctorAvatarPicker({
  doctorName,
  photoKey,
  photoUrl,
  onChange,
}: DoctorAvatarPickerProps) {
  const initialTab: PickerTab = photoUrl
    ? 'upload'
    : isInitialsAvatarKey(photoKey) || photoKey.startsWith('avatar_')
    ? 'avatars'
    : 'portraits';

  const [tab, setTab] = useState<PickerTab>(initialTab);
  const [uploadError, setUploadError] = useState('');
  const [processing, setProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const portraits = DOCTOR_PORTRAIT_OPTIONS.filter((o) => o.category === 'portrait');
  const avatars3d = DOCTOR_PORTRAIT_OPTIONS.filter((o) => o.category === 'avatar3d');
  const initials = getDoctorInitials(doctorName);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    if (!file.type.startsWith('image/')) {
      setUploadError('Please select a JPG, PNG, or WebP image file.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setUploadError('Please choose an image smaller than 8 MB.');
      return;
    }
    setProcessing(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      onChange({ photoKey, photoUrl: dataUrl });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to process photo.');
    } finally {
      setProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="bg-background/80 border border-border rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <DoctorAvatar
            name={doctorName || 'Doctor'}
            photoKey={photoKey}
            photoUrl={photoUrl}
            className="w-14 h-14 rounded-2xl border border-border shadow-soft"
            textClassName="text-lg"
          />
          <div>
            <p className="text-xs font-bold text-foreground">Doctor Photo / Avatar</p>
            <p className="text-[11px] text-muted-foreground">
              Choose an AI-generated portrait, a 3D/initials avatar, or upload a real photo.
            </p>
          </div>
        </div>

        <div className="inline-flex items-center p-1 bg-card border border-border rounded-xl">
          <button
            type="button"
            onClick={() => setTab('portraits')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              tab === 'portraits'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            AI Portraits
          </button>
          <button
            type="button"
            onClick={() => setTab('avatars')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              tab === 'avatars'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <UserCircle2 className="w-3.5 h-3.5" />
            Avatars
          </button>
          <button
            type="button"
            onClick={() => setTab('upload')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              tab === 'upload'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Photo
          </button>
        </div>
      </div>

      {tab === 'portraits' && (
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
          {portraits.map((option) => {
            const selected = !photoUrl && photoKey === option.key;
            return (
              <button
                key={option.key}
                type="button"
                onClick={() => onChange({ photoKey: option.key, photoUrl: '' })}
                className={`group relative rounded-xl p-1.5 border text-left transition-all cursor-pointer ${
                  selected
                    ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                    : 'border-border bg-card hover:border-primary/40'
                }`}
              >
                <div className="aspect-square rounded-lg overflow-hidden bg-muted relative">
                  <img
                    src={option.src}
                    alt={option.label}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  {selected && (
                    <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
                <p className="text-[10px] font-medium text-foreground mt-1.5 text-center truncate">
                  {option.label}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {tab === 'avatars' && (
        <div className="space-y-3">
          <div>
            <p className="text-[11px] font-semibold text-muted-foreground mb-2">
              3D Illustrated AI Avatars
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {avatars3d.map((option) => {
                const selected = !photoUrl && photoKey === option.key;
                return (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => onChange({ photoKey: option.key, photoUrl: '' })}
                    className={`rounded-xl p-2 border flex items-center gap-2.5 transition-all cursor-pointer ${
                      selected
                        ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                        : 'border-border bg-card hover:border-primary/40'
                    }`}
                  >
                    <img
                      src={option.src}
                      alt={option.label}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-lg object-cover bg-muted shrink-0"
                    />
                    <span className="text-xs font-medium text-foreground text-left leading-tight">
                      {option.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold text-muted-foreground mb-2">
              Minimal Initials Avatars
            </p>
            <div className="flex flex-wrap gap-2.5">
              {INITIALS_AVATAR_STYLES.map((style) => {
                const selected = !photoUrl && photoKey === style.key;
                return (
                  <button
                    key={style.key}
                    type="button"
                    onClick={() => onChange({ photoKey: style.key, photoUrl: '' })}
                    title={style.label}
                    className={`relative rounded-2xl p-1 border transition-all cursor-pointer ${
                      selected
                        ? 'border-primary ring-2 ring-primary/25'
                        : 'border-border hover:border-primary/40'
                    }`}
                  >
                    <div
                      className={`w-11 h-11 rounded-xl ${style.bgClass} ${style.textClass} flex items-center justify-center font-display font-bold text-sm`}
                    >
                      {initials}
                    </div>
                    {selected && (
                      <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow">
                        <Check className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {tab === 'upload' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={processing}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-secondary-foreground bg-secondary border border-border rounded-xl hover:opacity-90 cursor-pointer disabled:opacity-60"
            >
              <Upload className="w-3.5 h-3.5" />
              {processing ? 'Processing...' : photoUrl ? 'Replace Photo' : 'Choose Photo from Device'}
            </button>
            {photoUrl && (
              <button
                type="button"
                onClick={() => onChange({ photoKey: photoKey || 'ananya', photoUrl: '' })}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-muted-foreground border border-border rounded-xl hover:text-destructive cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Remove Custom Photo
              </button>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Photos are automatically cropped square and optimized (256×256) so they load quickly for patients.
          </p>
          {uploadError && (
            <p className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-xl px-3 py-2">
              {uploadError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
