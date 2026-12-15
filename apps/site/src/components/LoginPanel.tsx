'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Locale, safeNext } from '@/lib/i18n';
import { AuthForm } from './AuthForm';

export function LoginPanel({ locale }: { locale: Locale }) {
  const router = useRouter();
  const next = useSearchParams().get('next') ?? '';
  const target = safeNext(next, locale);
  return <AuthForm locale={locale} onDone={() => router.push(target)} />;
}
