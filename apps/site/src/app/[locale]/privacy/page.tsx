import { isLocale, Locale, t } from '@/lib/i18n';

const TEXT: Record<Locale, string[]> = {
  fr: [
    'SafarHub est un projet de démonstration : les établissements, les prix et les paiements sont fictifs.',
    'Données collectées : votre compte (nom, e-mail), vos réservations et le nom, l’e-mail et le téléphone du voyageur principal. Elles servent uniquement à gérer la réservation et sont transmises à l’établissement concerné.',
    'Paiement : le numéro de carte n’est jamais conservé ; seuls la marque et les quatre derniers chiffres figurent sur le reçu.',
    'Sécurité : mots de passe hachés (Argon2id), session dans un cookie HttpOnly, aucune donnée de suivi publicitaire.',
  ],
  en: [
    'SafarHub is a demo project: properties, prices and payments are fictitious.',
    'Data we collect: your account (name, e-mail), your bookings and the lead traveller’s name, e-mail and phone. They are only used to manage the booking and are shared with the property concerned.',
    'Payment: the card number is never stored; only the brand and the last four digits appear on the receipt.',
    'Security: hashed passwords (Argon2id), session in an HttpOnly cookie, no advertising trackers.',
  ],
  ar: [
    'SafarHub مشروع تجريبي: المؤسسات والأسعار والمدفوعات وهمية.',
    'البيانات المجمعة: حسابك (الاسم والبريد الإلكتروني)، حجوزاتك، واسم المسافر الرئيسي وبريده وهاتفه. تُستعمل فقط لتدبير الحجز وتُرسل إلى المؤسسة المعنية.',
    'الدفع: لا يُحفظ رقم البطاقة أبدًا؛ يظهر في الإيصال نوع البطاقة وآخر أربعة أرقام فقط.',
    'الأمان: كلمات مرور مشفرة (Argon2id)، جلسة في ملف تعريف HttpOnly، ولا أدوات تتبع إشهارية.',
  ],
};

export default async function Privacy({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : 'fr';
  return (
    <div className="container" style={{ maxWidth: 760 }}>
      <h1 style={{ marginTop: 28 }}>{t(locale).privacy}</h1>
      {TEXT[locale].map((p) => <p key={p}>{p}</p>)}
    </div>
  );
}
