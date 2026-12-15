import type { Locale } from './i18n';

/** Strings for reviews, favourites, promo codes, invoices, GDPR and Stripe. */
const fr = {
  reviews: {
    title: 'Avis des voyageurs',
    none: 'Pas encore d’avis.',
    count: (n: number) => `${n} avis`,
    outOf: '/ 5',
    reply: 'Réponse de l’établissement',
    themes: 'Ce que les voyageurs mentionnent',
    themesNote: 'Thèmes repérés automatiquement dans les commentaires (analyse lexicale, elle peut se tromper).',
    mentions: (p: number, n: number) => `${p} positif${p > 1 ? 's' : ''} · ${n} négatif${n > 1 ? 's' : ''}`,
    aspects: {
      cleanliness: 'Propreté', staff: 'Accueil', breakfast: 'Petit-déjeuner', location: 'Emplacement', noise: 'Calme',
      value: 'Rapport qualité-prix', comfort: 'Confort', guide: 'Guide',
    } as Record<string, string>,
    stars: (n: number) => `${n} sur 5`,
  },
  favorites: { add: 'Ajouter aux favoris', remove: 'Retirer des favoris', title: 'Mes favoris', empty: 'Aucun favori pour l’instant.', signIn: 'Connectez-vous pour enregistrer des favoris.' },
  promo: { label: 'Code promo (facultatif)', discount: 'Réduction', applied: (code: string) => `Code ${code} appliqué` },
  invoice: 'Facture (PDF)',
  review: {
    write: 'Laisser un avis', rating: 'Note', comment: 'Votre avis', submit: 'Publier', cancel: 'Fermer',
    hint: 'Visible par tous avec votre prénom et l’initiale de votre nom.', yours: 'Votre avis', thanks: 'Merci ! Votre avis est publié.',
  },
  data: {
    title: 'Mes données',
    text: 'Vous pouvez télécharger toutes les données que SafarHub conserve sur vous, ou supprimer votre compte.',
    export: 'Télécharger mes données (JSON)',
    delete: 'Supprimer mon compte',
    deleteText: 'Vos réservations passées sont anonymisées (les montants restent, pour la comptabilité), vos avis sont signés « Voyageur », vos favoris et votre compte sont supprimés. Action définitive.',
    password: 'Confirmez avec votre mot de passe',
    confirm: 'Supprimer définitivement',
    deleted: 'Votre compte a été supprimé.',
    wrongPassword: 'Mot de passe incorrect.',
  },
  stripe: {
    secure: 'Paiement sécurisé par Stripe, en mode test : aucun débit réel. Carte de test 4242 4242 4242 4242, une date future et un CVC quelconque.',
    loading: 'Chargement du formulaire de paiement…',
  },
};

export type Extra = typeof fr;

const en: Extra = {
  reviews: {
    title: 'Guest reviews',
    none: 'No reviews yet.',
    count: (n) => `${n} review${n > 1 ? 's' : ''}`,
    outOf: '/ 5',
    reply: 'Reply from the property',
    themes: 'What guests mention',
    themesNote: 'Themes detected automatically in the comments (lexical analysis, it can be wrong).',
    mentions: (p, n) => `${p} positive · ${n} negative`,
    aspects: {
      cleanliness: 'Cleanliness', staff: 'Staff', breakfast: 'Breakfast', location: 'Location', noise: 'Quiet',
      value: 'Value for money', comfort: 'Comfort', guide: 'Guide',
    },
    stars: (n) => `${n} out of 5`,
  },
  favorites: { add: 'Add to favourites', remove: 'Remove from favourites', title: 'My favourites', empty: 'No favourites yet.', signIn: 'Sign in to save favourites.' },
  promo: { label: 'Promo code (optional)', discount: 'Discount', applied: (code) => `Code ${code} applied` },
  invoice: 'Invoice (PDF)',
  review: {
    write: 'Write a review', rating: 'Rating', comment: 'Your review', submit: 'Publish', cancel: 'Close',
    hint: 'Shown to everyone with your first name and initial.', yours: 'Your review', thanks: 'Thank you! Your review is published.',
  },
  data: {
    title: 'My data',
    text: 'You can download all the data SafarHub keeps about you, or delete your account.',
    export: 'Download my data (JSON)',
    delete: 'Delete my account',
    deleteText: 'Past bookings are anonymised (amounts are kept for accounting), your reviews are signed “Traveller”, your favourites and your account are deleted. This cannot be undone.',
    password: 'Confirm with your password',
    confirm: 'Delete for good',
    deleted: 'Your account has been deleted.',
    wrongPassword: 'Wrong password.',
  },
  stripe: {
    secure: 'Secure payment by Stripe, in test mode: no real charge. Test card 4242 4242 4242 4242, any future date and any CVC.',
    loading: 'Loading the payment form…',
  },
};

const ar: Extra = {
  reviews: {
    title: 'آراء المسافرين',
    none: 'لا توجد آراء بعد.',
    count: (n) => `${n} رأي`,
    outOf: '/ 5',
    reply: 'رد المؤسسة',
    themes: 'ما يذكره المسافرون',
    themesNote: 'مواضيع مستخرجة آليًا من التعليقات (تحليل معجمي، قد يخطئ).',
    mentions: (p, n) => `${p} إيجابي · ${n} سلبي`,
    aspects: {
      cleanliness: 'النظافة', staff: 'الاستقبال', breakfast: 'الفطور', location: 'الموقع', noise: 'الهدوء',
      value: 'القيمة مقابل السعر', comfort: 'الراحة', guide: 'المرشد',
    },
    stars: (n) => `${n} من 5`,
  },
  favorites: { add: 'أضف إلى المفضلة', remove: 'أزل من المفضلة', title: 'مفضلتي', empty: 'لا توجد عناصر مفضلة بعد.', signIn: 'سجّل الدخول لحفظ المفضلة.' },
  promo: { label: 'رمز ترويجي (اختياري)', discount: 'تخفيض', applied: (code) => `تم تطبيق الرمز ${code}` },
  invoice: 'الفاتورة (PDF)',
  review: {
    write: 'اكتب رأيك', rating: 'التقييم', comment: 'رأيك', submit: 'نشر', cancel: 'إغلاق',
    hint: 'يظهر للجميع باسمك الأول والحرف الأول من اسم العائلة.', yours: 'رأيك', thanks: 'شكرًا! تم نشر رأيك.',
  },
  data: {
    title: 'بياناتي',
    text: 'يمكنك تنزيل كل البيانات التي يحتفظ بها SafarHub عنك، أو حذف حسابك.',
    export: 'تنزيل بياناتي (JSON)',
    delete: 'حذف حسابي',
    deleteText: 'تُجهَّل حجوزاتك السابقة (تبقى المبالغ لأغراض المحاسبة)، وتُوقَّع آراؤك باسم «مسافر»، وتُحذف مفضلتك وحسابك. لا يمكن التراجع.',
    password: 'أكّد بكلمة المرور',
    confirm: 'حذف نهائي',
    deleted: 'تم حذف حسابك.',
    wrongPassword: 'كلمة المرور غير صحيحة.',
  },
  stripe: {
    secure: 'دفع آمن عبر Stripe في الوضع التجريبي: لا خصم حقيقي. البطاقة التجريبية 4242 4242 4242 4242 مع تاريخ مستقبلي وأي رمز أمان.',
    loading: 'جارٍ تحميل نموذج الدفع…',
  },
};

const EXTRA: Record<Locale, Extra> = { fr, en, ar };
export const x = (locale: Locale): Extra => EXTRA[locale];
