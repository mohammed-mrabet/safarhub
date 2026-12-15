export const LOCALES = ['fr', 'en', 'ar'] as const;
export type Locale = (typeof LOCALES)[number];

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

export const dir = (locale: Locale) => (locale === 'ar' ? 'rtl' : 'ltr');

/** Where to go after signing in: only a path of this site (no open redirect through ?next=https://evil.example). */
export function safeNext(next: string, locale: Locale): string {
  return /^\/(fr|en|ar)(\/[A-Za-z0-9._~%-]*)*(\?[^\\]*)?$/.test(next) && !next.includes('//') ? next : `/${locale}`;
}

/** "Label : value" in French typography, "Label: value" otherwise. */
export const colon = (locale: Locale) => (locale === 'fr' ? ' : ' : ': ');

/** Language names shown in the switcher, each in its own language. */
export const LANGUAGE_NAMES: Record<Locale, string> = { fr: 'Français', en: 'English', ar: 'العربية' };

const fr = {
  brand: 'SafarHub',
  tagline: 'Riads, hôtels et excursions au Maroc',
  nav: { stays: 'Hébergements', excursions: 'Excursions', account: 'Mes réservations', signIn: 'Se connecter', signOut: 'Se déconnecter' },
  heroTitle: 'Le Maroc, réservé en quelques clics',
  heroText: 'Riads de médina, kasbahs du désert et excursions avec des guides locaux. Prix en dirhams, confirmation immédiate.',
  search: { city: 'Destination', anyCity: 'Toutes les villes', checkIn: 'Arrivée', checkOut: 'Départ', guests: 'Voyageurs', submit: 'Rechercher' },
  destinations: 'Destinations',
  stays: (n: number) => `${n} hébergement${n > 1 ? 's' : ''}`,
  tours: (n: number) => `${n} excursion${n > 1 ? 's' : ''}`,
  results: (n: number) => `${n} hébergement${n > 1 ? 's' : ''} disponible${n > 1 ? 's' : ''}`,
  noResults: 'Aucun hébergement disponible pour ces critères. Essayez d’autres dates.',
  from: 'à partir de',
  perNight: '/ nuit',
  totalFor: (n: number) => `total pour ${n} nuit${n > 1 ? 's' : ''}`,
  chooseDates: 'Choisissez vos dates pour voir les prix exacts.',
  types: { hotel: 'Hôtel', riad: 'Riad', guesthouse: 'Maison d’hôtes', kasbah: 'Kasbah' } as Record<string, string>,
  stars: (n: number) => `${n} étoile${n > 1 ? 's' : ''}`,
  amenities: {
    wifi: 'Wi-Fi', pool: 'Piscine', spa: 'Spa', hammam: 'Hammam', parking: 'Parking', restaurant: 'Restaurant', breakfast: 'Petit-déjeuner',
    air_conditioning: 'Climatisation', terrace: 'Terrasse', airport_shuttle: 'Navette aéroport', family_rooms: 'Chambres familiales', accessible: 'Accessible PMR',
  } as Record<string, string>,
  includes: {
    transport: 'Transport', guide: 'Guide', lunch: 'Déjeuner', dinner: 'Dîner', breakfast: 'Petit-déjeuner', entrance_fees: 'Entrées',
    camel_ride: 'Balade à dromadaire', camp_night: 'Nuit en bivouac', tea: 'Thé à la menthe', pickup: 'Prise en charge',
  } as Record<string, string>,
  policy: {
    flexible: 'Annulation gratuite jusqu’à 48 h avant',
    moderate: 'Gratuite jusqu’à 7 jours avant, 50 % remboursés jusqu’à 48 h avant',
    non_refundable: 'Non remboursable',
  } as Record<string, string>,
  rooms: 'Chambres',
  upTo: (n: number) => `jusqu’à ${n} personne${n > 1 ? 's' : ''}`,
  left: (n: number) => (n <= 3 ? `plus que ${n} !` : `${n} disponibles`),
  soldOut: 'Complet à ces dates',
  book: 'Réserver',
  checkInOut: (a: string, b: string) => `Arrivée à partir de ${a}, départ avant ${b}`,
  touristTax: (m: string) => `Taxe de séjour : ${m} par adulte et par nuit`,
  duration: (h: number) => (h >= 24 ? `${Math.round(h / 24)} jour${h >= 48 ? 's' : ''}` : `${h} h`),
  meetingPoint: 'Point de rendez-vous',
  departures: 'Prochains départs',
  noDepartures: 'Aucun départ ouvert pour le moment.',
  seats: (n: number) => (n === 0 ? 'Complet' : `${n} place${n > 1 ? 's' : ''}`),
  perAdult: '/ adulte',
  child: 'enfant',
  checkout: {
    title: 'Finaliser la réservation',
    signInFirst: 'Connectez-vous ou créez un compte pour réserver.',
    guestName: 'Nom du voyageur principal', email: 'E-mail', phone: 'Téléphone (facultatif)', requests: 'Demandes particulières (facultatif)',
    adults: 'Adultes', children: 'Enfants', rooms: 'Chambres',
    hold: 'Bloquer et passer au paiement',
    held: (m: string) => `Votre réservation est bloquée ${m}. Payez avant la fin du délai.`,
    remaining: 'Temps restant',
    card: 'Numéro de carte', expiry: 'Expiration (MM/AA)', cvc: 'CVC',
    pay: (m: string) => `Payer ${m}`,
    testCards: 'Mode test : aucun paiement réel. Carte acceptée 4242 4242 4242 4242, refusée 4000 0000 0000 0002.',
    confirming: 'Paiement accepté, confirmation en cours…',
    confirmed: 'Réservation confirmée !',
    confirmedText: (ref: string) => `Votre référence : ${ref}. Un e-mail de confirmation vous a été envoyé.`,
    expired: 'Le délai de paiement est dépassé : la chambre ou la place a été remise en vente.',
    declined: {
      card_declined: 'Carte refusée par la banque.', insufficient_funds: 'Fonds insuffisants.', expired_card: 'Carte expirée.',
      incorrect_cvc: 'Code de sécurité incorrect.', not_a_test_card: 'Mode test : utilisez une carte de test.',
    } as Record<string, string>,
    summary: 'Récapitulatif', subtotal: 'Hébergement', tax: 'Taxe de séjour', total: 'Total', chargedIn: 'Montant débité en dirhams (MAD).',
  },
  auth: {
    signIn: 'Se connecter', register: 'Créer un compte', email: 'E-mail', password: 'Mot de passe', fullName: 'Nom complet',
    passwordHint: '12 caractères minimum (une phrase est idéale).', noAccount: 'Pas encore de compte ?', haveAccount: 'Déjà un compte ?',
    failed: 'E-mail ou mot de passe incorrect.', exists: 'Un compte existe déjà avec cet e-mail.', tooMany: 'Trop de tentatives, réessayez dans une minute.',
  },
  account: {
    title: 'Mes réservations', empty: 'Vous n’avez pas encore de réservation.', cancel: 'Annuler',
    cancelConfirm: (m: string) => `Annuler cette réservation ? Remboursement : ${m}.`, refunded: (m: string) => `Remboursé : ${m}`,
  },
  status: {
    held: 'En attente de paiement', confirmed: 'Confirmée', checked_in: 'En cours', completed: 'Terminée', cancelled: 'Annulée', expired: 'Expirée', no_show: 'Non présenté',
  } as Record<string, string>,
  currencyNote: (date: string) => `Prix en EUR et USD indicatifs (taux du ${date}). Paiement en MAD.`,
  error: 'Une erreur est survenue, merci de réessayer.',
  privacy: 'Confidentialité',
  demo: 'Projet de démonstration : établissements, prix et paiements fictifs.',
  nights: (n: number) => `${n} nuit${n > 1 ? 's' : ''}`,
  guests: (n: number) => `${n} voyageur${n > 1 ? 's' : ''}`,
};

export type Dictionary = typeof fr;

const en: Dictionary = {
  ...fr,
  tagline: 'Riads, hotels and excursions in Morocco',
  nav: { stays: 'Stays', excursions: 'Excursions', account: 'My bookings', signIn: 'Sign in', signOut: 'Sign out' },
  heroTitle: 'Morocco, booked in a few clicks',
  heroText: 'Medina riads, desert kasbahs and excursions with local guides. Prices in dirhams, instant confirmation.',
  search: { city: 'Destination', anyCity: 'All cities', checkIn: 'Check-in', checkOut: 'Check-out', guests: 'Guests', submit: 'Search' },
  destinations: 'Destinations',
  stays: (n) => `${n} stay${n > 1 ? 's' : ''}`,
  tours: (n) => `${n} excursion${n > 1 ? 's' : ''}`,
  results: (n) => `${n} stay${n > 1 ? 's' : ''} available`,
  noResults: 'Nothing available for these criteria. Try other dates.',
  from: 'from',
  perNight: '/ night',
  totalFor: (n) => `total for ${n} night${n > 1 ? 's' : ''}`,
  chooseDates: 'Choose your dates to see exact prices.',
  types: { hotel: 'Hotel', riad: 'Riad', guesthouse: 'Guest house', kasbah: 'Kasbah' },
  stars: (n) => `${n} star${n > 1 ? 's' : ''}`,
  amenities: {
    wifi: 'Wi-Fi', pool: 'Pool', spa: 'Spa', hammam: 'Hammam', parking: 'Parking', restaurant: 'Restaurant', breakfast: 'Breakfast',
    air_conditioning: 'Air conditioning', terrace: 'Terrace', airport_shuttle: 'Airport shuttle', family_rooms: 'Family rooms', accessible: 'Accessible',
  },
  includes: {
    transport: 'Transport', guide: 'Guide', lunch: 'Lunch', dinner: 'Dinner', breakfast: 'Breakfast', entrance_fees: 'Entrance fees',
    camel_ride: 'Camel ride', camp_night: 'Night in a desert camp', tea: 'Mint tea', pickup: 'Pick-up',
  },
  policy: { flexible: 'Free cancellation up to 48 h before', moderate: 'Free up to 7 days before, 50% refunded up to 48 h before', non_refundable: 'Non-refundable' },
  rooms: 'Rooms',
  upTo: (n) => `up to ${n} guest${n > 1 ? 's' : ''}`,
  left: (n) => (n <= 3 ? `only ${n} left!` : `${n} available`),
  soldOut: 'Sold out for these dates',
  book: 'Book',
  checkInOut: (a, b) => `Check-in from ${a}, check-out by ${b}`,
  touristTax: (m) => `Tourist tax: ${m} per adult per night`,
  duration: (h) => (h >= 24 ? `${Math.round(h / 24)} day${h >= 48 ? 's' : ''}` : `${h} h`),
  meetingPoint: 'Meeting point',
  departures: 'Next departures',
  noDepartures: 'No open departure for now.',
  seats: (n) => (n === 0 ? 'Full' : `${n} seat${n > 1 ? 's' : ''}`),
  perAdult: '/ adult',
  child: 'child',
  checkout: {
    title: 'Complete your booking',
    signInFirst: 'Sign in or create an account to book.',
    guestName: 'Lead traveller name', email: 'E-mail', phone: 'Phone (optional)', requests: 'Special requests (optional)',
    adults: 'Adults', children: 'Children', rooms: 'Rooms',
    hold: 'Hold and go to payment',
    held: (m) => `Your booking is held ${m}. Pay before the time runs out.`,
    remaining: 'Time left',
    card: 'Card number', expiry: 'Expiry (MM/YY)', cvc: 'CVC',
    pay: (m) => `Pay ${m}`,
    testCards: 'Test mode: no real payment. Accepted card 4242 4242 4242 4242, declined 4000 0000 0000 0002.',
    confirming: 'Payment accepted, confirming…',
    confirmed: 'Booking confirmed!',
    confirmedText: (ref) => `Your reference: ${ref}. A confirmation e-mail is on its way.`,
    expired: 'The payment time ran out: the room or seat is back on sale.',
    declined: {
      card_declined: 'Card declined by the bank.', insufficient_funds: 'Insufficient funds.', expired_card: 'Expired card.',
      incorrect_cvc: 'Incorrect security code.', not_a_test_card: 'Test mode: please use a test card.',
    },
    summary: 'Summary', subtotal: 'Accommodation', tax: 'Tourist tax', total: 'Total', chargedIn: 'Charged in Moroccan dirhams (MAD).',
  },
  auth: {
    signIn: 'Sign in', register: 'Create an account', email: 'E-mail', password: 'Password', fullName: 'Full name',
    passwordHint: 'At least 12 characters (a passphrase is ideal).', noAccount: 'No account yet?', haveAccount: 'Already have an account?',
    failed: 'Wrong e-mail or password.', exists: 'An account already exists with this e-mail.', tooMany: 'Too many attempts, try again in a minute.',
  },
  account: {
    title: 'My bookings', empty: 'You have no bookings yet.', cancel: 'Cancel',
    cancelConfirm: (m) => `Cancel this booking? Refund: ${m}.`, refunded: (m) => `Refunded: ${m}`,
  },
  status: { held: 'Awaiting payment', confirmed: 'Confirmed', checked_in: 'In progress', completed: 'Completed', cancelled: 'Cancelled', expired: 'Expired', no_show: 'No-show' },
  currencyNote: (date) => `EUR and USD prices are indicative (rates of ${date}). Payment in MAD.`,
  error: 'Something went wrong, please try again.',
  privacy: 'Privacy',
  demo: 'Demo project: properties, prices and payments are fictitious.',
  nights: (n) => `${n} night${n > 1 ? 's' : ''}`,
  guests: (n) => `${n} guest${n > 1 ? 's' : ''}`,
};

const ar: Dictionary = {
  ...fr,
  brand: 'SafarHub',
  tagline: 'رياضات وفنادق ورحلات في المغرب',
  nav: { stays: 'الإقامات', excursions: 'الرحلات', account: 'حجوزاتي', signIn: 'تسجيل الدخول', signOut: 'تسجيل الخروج' },
  heroTitle: 'المغرب، بحجز في بضع نقرات',
  heroText: 'رياضات المدينة العتيقة، قصبات الصحراء ورحلات مع مرشدين محليين. الأسعار بالدرهم وتأكيد فوري.',
  search: { city: 'الوجهة', anyCity: 'كل المدن', checkIn: 'الوصول', checkOut: 'المغادرة', guests: 'المسافرون', submit: 'بحث' },
  destinations: 'الوجهات',
  stays: (n) => `${n} إقامة`,
  tours: (n) => `${n} رحلة`,
  results: (n) => `${n} إقامة متاحة`,
  noResults: 'لا توجد إقامة متاحة لهذه المعايير. جرّب تواريخ أخرى.',
  from: 'ابتداءً من',
  perNight: '/ ليلة',
  totalFor: (n) => `المجموع لـ ${n} ليلة`,
  chooseDates: 'اختر التواريخ لرؤية الأسعار الدقيقة.',
  types: { hotel: 'فندق', riad: 'رياض', guesthouse: 'دار ضيافة', kasbah: 'قصبة' },
  stars: (n) => `${n} نجوم`,
  amenities: {
    wifi: 'واي فاي', pool: 'مسبح', spa: 'سبا', hammam: 'حمّام', parking: 'موقف سيارات', restaurant: 'مطعم', breakfast: 'فطور',
    air_conditioning: 'تكييف', terrace: 'سطح', airport_shuttle: 'نقل من المطار', family_rooms: 'غرف عائلية', accessible: 'ولوجية',
  },
  includes: {
    transport: 'النقل', guide: 'مرشد', lunch: 'غداء', dinner: 'عشاء', breakfast: 'فطور', entrance_fees: 'رسوم الدخول',
    camel_ride: 'جولة على الجمل', camp_night: 'ليلة في مخيم', tea: 'شاي بالنعناع', pickup: 'التوصيل',
  },
  policy: { flexible: 'إلغاء مجاني حتى 48 ساعة قبل الموعد', moderate: 'مجاني حتى 7 أيام قبل الموعد، واسترداد 50٪ حتى 48 ساعة', non_refundable: 'غير قابل للاسترداد' },
  rooms: 'الغرف',
  upTo: (n) => `حتى ${n} أشخاص`,
  left: (n) => (n <= 3 ? `بقي ${n} فقط!` : `${n} متاحة`),
  soldOut: 'محجوز بالكامل في هذه التواريخ',
  book: 'احجز',
  checkInOut: (a, b) => `الوصول ابتداءً من ${a}، والمغادرة قبل ${b}`,
  touristTax: (m) => `ضريبة الإقامة: ${m} لكل بالغ ولكل ليلة`,
  duration: (h) => (h >= 24 ? `${Math.round(h / 24)} يوم` : `${h} ساعات`),
  meetingPoint: 'نقطة اللقاء',
  departures: 'المواعيد القادمة',
  noDepartures: 'لا توجد مواعيد مفتوحة حاليًا.',
  seats: (n) => (n === 0 ? 'مكتمل' : `${n} مقاعد`),
  perAdult: '/ بالغ',
  child: 'طفل',
  checkout: {
    title: 'إتمام الحجز',
    signInFirst: 'سجّل الدخول أو أنشئ حسابًا للحجز.',
    guestName: 'اسم المسافر الرئيسي', email: 'البريد الإلكتروني', phone: 'الهاتف (اختياري)', requests: 'طلبات خاصة (اختياري)',
    adults: 'البالغون', children: 'الأطفال', rooms: 'الغرف',
    hold: 'احجز مؤقتًا وانتقل إلى الدفع',
    held: (m) => `حجزك محجوز مؤقتًا ${m}. ادفع قبل انتهاء المهلة.`,
    remaining: 'الوقت المتبقي',
    card: 'رقم البطاقة', expiry: 'تاريخ الانتهاء (شهر/سنة)', cvc: 'رمز الأمان',
    pay: (m) => `ادفع ${m}`,
    testCards: 'وضع تجريبي: لا دفع حقيقي. البطاقة المقبولة 4242 4242 4242 4242، والمرفوضة 4000 0000 0000 0002.',
    confirming: 'تم قبول الدفع، جارٍ التأكيد…',
    confirmed: 'تم تأكيد الحجز!',
    confirmedText: (ref) => `مرجع حجزك: ${ref}. أرسلنا إليك رسالة تأكيد.`,
    expired: 'انتهت مهلة الدفع: أعيدت الغرفة أو المقعد إلى البيع.',
    declined: {
      card_declined: 'رفض البنك البطاقة.', insufficient_funds: 'رصيد غير كافٍ.', expired_card: 'البطاقة منتهية الصلاحية.',
      incorrect_cvc: 'رمز الأمان غير صحيح.', not_a_test_card: 'وضع تجريبي: استعمل بطاقة تجريبية.',
    },
    summary: 'الملخص', subtotal: 'الإقامة', tax: 'ضريبة الإقامة', total: 'المجموع', chargedIn: 'يُخصم المبلغ بالدرهم المغربي.',
  },
  auth: {
    signIn: 'تسجيل الدخول', register: 'إنشاء حساب', email: 'البريد الإلكتروني', password: 'كلمة المرور', fullName: 'الاسم الكامل',
    passwordHint: '12 حرفًا على الأقل (يُفضَّل استعمال جملة).', noAccount: 'ليس لديك حساب؟', haveAccount: 'لديك حساب؟',
    failed: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.', exists: 'يوجد حساب بهذا البريد الإلكتروني.', tooMany: 'محاولات كثيرة، أعد المحاولة بعد دقيقة.',
  },
  account: {
    title: 'حجوزاتي', empty: 'لا توجد لديك حجوزات بعد.', cancel: 'إلغاء',
    cancelConfirm: (m) => `إلغاء هذا الحجز؟ المبلغ المسترد: ${m}.`, refunded: (m) => `تم استرداد: ${m}`,
  },
  status: { held: 'في انتظار الدفع', confirmed: 'مؤكد', checked_in: 'جارٍ', completed: 'منتهٍ', cancelled: 'ملغى', expired: 'منتهي الصلاحية', no_show: 'لم يحضر' },
  currencyNote: (date) => `الأسعار باليورو والدولار تقريبية (أسعار صرف ${date}). الدفع بالدرهم.`,
  error: 'حدث خطأ، يرجى إعادة المحاولة.',
  privacy: 'الخصوصية',
  demo: 'مشروع تجريبي: المؤسسات والأسعار والمدفوعات وهمية.',
  nights: (n) => `${n} ليلة`,
  guests: (n) => `${n} مسافرين`,
};

const DICTIONARIES: Record<Locale, Dictionary> = { fr, en, ar };

export const t = (locale: Locale): Dictionary => DICTIONARIES[locale];
