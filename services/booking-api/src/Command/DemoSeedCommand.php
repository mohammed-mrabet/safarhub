<?php

declare(strict_types=1);

namespace App\Command;

use App\Booking\BookingService;
use App\Controller\Partner\PropertyController;
use App\Domain\CancellationPolicy;
use App\Domain\PropertyType;
use App\Domain\PublicationStatus;
use App\Entity\Booking;
use App\Entity\Departure;
use App\Entity\Excursion;
use App\Entity\Guest;
use App\Entity\Property;
use App\Entity\PromoCode;
use App\Entity\Review;
use App\Outbox\EventRecorder;
use App\Entity\RoomType;
use App\Inventory\InventoryService;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\Workflow\WorkflowInterface;

/**
 * Fictitious demo catalogue: every establishment, excursion, price and
 * traveller below is invented. Refuses to run in production unless the
 * stack is explicitly a demo one (SAFARHUB_DEMO=1).
 */
#[AsCommand('app:demo:seed', 'Load a fictitious demo catalogue with bookings')]
final class DemoSeedCommand
{
    public const ORG_RIADS = 'org-demo-riads';
    public const ORG_HOTELS = 'org-demo-hotels';
    public const ORG_TOURS = 'org-demo-tours';

    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly InventoryService $inventory,
        private readonly BookingService $bookings,
        private readonly ClockInterface $clock,
        private readonly EventRecorder $events,
        #[Autowire(service: 'state_machine.booking')]
        private readonly WorkflowInterface $workflow,
    ) {
    }

    public function __invoke(SymfonyStyle $io): int
    {
        $demoStack = '1' === (string) ($_SERVER['SAFARHUB_DEMO'] ?? getenv('SAFARHUB_DEMO'));
        if ('prod' === ($_SERVER['APP_ENV'] ?? 'dev') && !$demoStack) {
            $io->error('Demo data is not allowed in production (set SAFARHUB_DEMO=1 on a demo stack).');

            return Command::FAILURE;
        }
        if ($this->em->getRepository(Property::class)->count([]) > 0) {
            $io->warning('The database already contains properties: nothing done.');

            return Command::SUCCESS;
        }
        $now = $this->clock->now();
        $today = $this->bookings->today();
        $types = [];

        foreach (self::properties() as $p) {
            $property = new Property(
                $p['org'], $p['name'], $p['type'], $p['city'], $p['address'], $p['description'], $p['stars'], $p['amenities'],
                $p['policy'], $p['tax'], '14:00', '12:00', $now,
            );
            $this->em->persist($property);
            foreach ($p['rooms'] as [$name, $description, $guests, $units, $price]) {
                $type = new RoomType($property, $name, $description, $guests, $units, $price);
                $property->getRoomTypes()->add($type);
                $this->em->persist($type);
                $types[] = $type;
            }
            $property->setStatus(PublicationStatus::Published, $now);
        }
        $this->em->flush();
        foreach ($types as $type) {
            $this->inventory->ensureNights($type, $today, $today->modify('+'.PropertyController::INVENTORY_DAYS.' days'));
        }
        // Weekend and high-season prices, to make the calendar realistic.
        foreach ($types as $type) {
            $this->inventory->updateCalendar($type, $today, $today->modify('+120 days'), [5, 6], (int) round($type->getBasePrice() * 1.2), null, null);
        }

        $departures = [];
        foreach (self::excursions() as $e) {
            $excursion = new Excursion($e['org'], $e['title'], $e['description'], $e['city'], $e['meetingPoint'], $e['hours'], $e['includes'], $e['adult'], $e['child'], $e['policy']);
            $excursion->setStatus(PublicationStatus::Published);
            $this->em->persist($excursion);
            $zone = new \DateTimeZone(BookingService::TIMEZONE);
            for ($day = 1; $day <= 60; ++$day) {
                $date = $today->modify("+{$day} days");
                if (\in_array((int) $date->format('N'), $e['weekdays'], true)) {
                    $startsAt = (new \DateTimeImmutable($date->format('Y-m-d').' '.$e['time'], $zone))->setTimezone(new \DateTimeZone('UTC'));
                    $departure = new Departure($excursion, $startsAt, $e['capacity']);
                    $this->em->persist($departure);
                    $departures[] = $departure;
                }
            }
        }
        $this->em->flush();

        $count = $this->seedBookings($types, $departures, $today, $now);
        $count += $this->seedPastStaysWithReviews($types, $today, $now);
        // Platform-wide welcome code, and one code of the riads partner.
        $this->em->persist(new PromoCode('BIENVENUE10', null, 10, $today, $today->modify('+1 year'), 1000));
        $this->em->persist(new PromoCode('RIAD15', self::ORG_RIADS, 15, $today, $today->modify('+6 months'), 50, 2));
        $this->em->flush();
        $io->success(\sprintf('%d properties, %d room types, %d excursions and %d bookings created (fictitious data).', \count(self::properties()), \count($types), \count(self::excursions()), $count));

        return Command::SUCCESS;
    }

    /**
     * @param list<RoomType>  $types
     * @param list<Departure> $departures
     */
    private function seedBookings(array $types, array $departures, \DateTimeImmutable $today, \DateTimeImmutable $now): int
    {
        $travellers = [
            ['Camille Martin', 'camille.martin@example.com', 'fr'], ['James Walker', 'james.walker@example.com', 'en'],
            ['Salma Bennani', 'salma.bennani@example.com', 'ar'], ['Lucas Bernard', 'lucas.bernard@example.com', 'fr'],
            ['Emma Schmidt', 'emma.schmidt@example.com', 'en'], ['Youssef Alaoui', 'youssef.alaoui@example.com', 'fr'],
            ['Chloé Petit', 'chloe.petit@example.com', 'fr'], ['Omar Tazi', 'omar.tazi@example.com', 'ar'],
        ];
        $count = 0;
        // [room type index, arrival offset in days, nights, final status]
        $stays = [[0, 0, 3, 'confirmed'], [2, 0, 2, 'confirmed'], [1, 3, 4, 'confirmed'], [4, 5, 2, 'confirmed'], [5, 9, 3, 'confirmed'],
            [3, 12, 5, 'confirmed'], [0, 15, 2, 'confirmed'], [6, 7, 3, 'confirmed'], [7, 20, 4, 'confirmed'], [2, 25, 3, 'cancelled'], [8, 2, 2, 'confirmed']];
        foreach ($stays as $i => [$typeIndex, $offset, $nights, $status]) {
            $type = $types[$typeIndex % \count($types)];
            [$name, $email, $locale] = $travellers[$i % \count($travellers)];
            $from = $today->modify("+{$offset} days");
            $to = $from->modify("+{$nights} days");
            $prices = $this->inventory->holdRooms($type, $from, $to, 1);
            $property = $type->getProperty();
            $startsAt = (new \DateTimeImmutable($from->format('Y-m-d').' 14:00', new \DateTimeZone(BookingService::TIMEZONE)))->setTimezone(new \DateTimeZone('UTC'));
            $booking = Booking::stay($type, $from, $to, 1, 2, 0, new Guest('demo-traveller-'.($i % 8), $name, $email, null),
                array_sum($prices), $property->getTouristTaxPerAdultNight() * 2 * $nights, ['nights' => $prices, 'units' => 1, 'touristTaxPerAdultNight' => $property->getTouristTaxPerAdultNight()],
                $startsAt, $now->modify('+15 minutes'), null, $now->modify('-'.(20 - $i).' days'));
            $booking->setLocale($locale);
            $this->confirm($booking, $now, $i);
            if ('cancelled' === $status) {
                $this->inventory->releaseRooms($type, $from, $to, 1);
                $this->workflow->apply($booking, 'cancel');
                $booking->markCancelled($now, $booking->getTotal(), 'Change of plans');
            }
            $this->em->persist($booking);
            ++$count;
        }
        foreach (\array_slice($departures, 0, 12) as $i => $departure) {
            [$name, $email, $locale] = $travellers[($i + 3) % \count($travellers)];
            $adults = 1 + $i % 3;
            $this->inventory->holdSeats($departure, $adults, $now);
            $excursion = $departure->getExcursion();
            $booking = Booking::excursion($departure, $adults, 0, new Guest('demo-traveller-'.(($i + 3) % 8), $name, $email, null),
                $adults * $excursion->getPriceAdult(), ['priceAdult' => $excursion->getPriceAdult(), 'priceChild' => $excursion->getPriceChild()],
                $now->modify('+15 minutes'), null, $now->modify('-'.(10 - $i % 10).' days'));
            $booking->setLocale($locale);
            $this->confirm($booking, $now, 100 + $i);
            $this->em->persist($booking);
            ++$count;
        }
        $this->em->flush();

        return $count;
    }

    /**
     * Completed stays of the past weeks, each with a review in the traveller's
     * language. The reviews go through the outbox like real ones, so the
     * analysis service processes them when it starts.
     *
     * @param list<RoomType> $types
     */
    private function seedPastStaysWithReviews(array $types, \DateTimeImmutable $today, \DateTimeImmutable $now): int
    {
        $count = 0;
        foreach (self::reviews() as $i => [$typeIndex, $name, $locale, $rating, $comment]) {
            $type = $types[$typeIndex];
            $out = $today->modify('-'.(3 + 4 * $i).' days');
            $in = $out->modify('-2 days');
            $startsAt = (new \DateTimeImmutable($in->format('Y-m-d').' 14:00', new \DateTimeZone(BookingService::TIMEZONE)))->setTimezone(new \DateTimeZone('UTC'));
            $price = $type->getBasePrice();
            $booking = Booking::stay($type, $in, $out, 1, 2, 0, new Guest('demo-past-'.$i, $name, 'past'.$i.'@example.com', null),
                2 * $price, $type->getProperty()->getTouristTaxPerAdultNight() * 4, ['nights' => [$in->format('Y-m-d') => $price, $in->modify('+1 day')->format('Y-m-d') => $price], 'units' => 1],
                $startsAt, $startsAt, null, $startsAt->modify('-20 days'));
            $booking->setLocale($locale);
            $booking->markPaid(\sprintf('pay_demo_past_%02d', $i), $startsAt->modify('-20 days'));
            foreach (['confirm', 'check_in', 'check_out'] as $transition) {
                $this->workflow->apply($booking, $transition);
            }
            $this->em->persist($booking);
            $review = new Review($booking, $type->getProperty(), null, $booking->getOrgId(), Review::publicName($name), $rating, $comment, $locale, $out->modify('+1 day 10:00'));
            $this->em->persist($review);
            $this->events->reviewSubmitted($review);
            ++$count;
        }
        $this->em->flush();

        return $count;
    }

    /** @return list<array{int, string, string, int, string}> [room type index, traveller, language, rating, comment] — all invented */
    private static function reviews(): array
    {
        return [
            [0, 'Claire Dubois', 'fr', 5, 'Riad magnifique et très propre. Le personnel est adorable et le petit-déjeuner sur la terrasse est délicieux. Emplacement idéal, à deux pas de la place.'],
            [0, 'Tom Becker', 'en', 4, 'Beautiful riad and very friendly staff. Breakfast was great. The rooms are a bit noisy at night because of the call to prayer and the street.'],
            [1, 'Sara El Idrissi', 'ar', 5, 'إقامة رائعة، الغرفة نظيفة جدا والموظفون لطفاء. الفطور لذيذ والموقع ممتاز.'],
            [2, 'Julien Morel', 'fr', 2, 'Chambre sale à notre arrivée et climatisation bruyante. Le petit-déjeuner était correct mais trop cher pour la qualité.'],
            [3, 'Hannah Lee', 'en', 3, 'Great location and helpful reception, but the room was small and not very clean. Breakfast was average.'],
            [4, 'Mehdi Amrani', 'fr', 4, 'Très bon rapport qualité-prix. Accueil chaleureux, chambre confortable. Seul bémol : le bruit de la rue le matin.'],
            [5, 'Laura Rossi', 'en', 5, 'Stunning views of the ocean, spotless room and a lovely breakfast. Excellent value for money.'],
            [6, 'Youssef Benali', 'ar', 2, 'الغرفة غير نظيفة والضجيج كثير في الليل. الموظفون لطفاء لكن السعر مرتفع.'],
            [8, 'Anne Martin', 'fr', 5, 'Une kasbah de rêve face aux dunes. Personnel aux petits soins, dîner excellent, literie très confortable.'],
        ];
    }

    private function confirm(Booking $booking, \DateTimeImmutable $now, int $n): void
    {
        $booking->markPaid(\sprintf('pay_demo_%04d', $n), $now);
        $this->workflow->apply($booking, 'confirm');
    }

    /** @return list<array<string, mixed>> */
    private static function properties(): array
    {
        $flex = CancellationPolicy::Flexible;
        $mod = CancellationPolicy::Moderate;

        return [
            [
                'org' => self::ORG_RIADS, 'name' => 'Riad Bab Saffron', 'type' => PropertyType::Riad, 'city' => 'Marrakech', 'stars' => null,
                'address' => 'Derb fictif 12, Médina, Marrakech', 'policy' => $flex, 'tax' => 2500,
                'amenities' => ['wifi', 'pool', 'hammam', 'breakfast', 'terrace', 'air_conditioning'],
                'description' => [
                    'fr' => 'Riad de six chambres autour d\'un patio planté d\'orangers, à cinq minutes à pied de la place Jemaa el-Fna. Petit-déjeuner servi sur la terrasse, hammam traditionnel et petite piscine.',
                    'en' => 'A six-room riad around a courtyard of orange trees, a five-minute walk from Jemaa el-Fna square. Breakfast on the roof terrace, traditional hammam and plunge pool.',
                    'ar' => 'رياض من ست غرف حول فناء مزروع بأشجار البرتقال، على بعد خمس دقائق سيرًا من ساحة جامع الفنا. فطور على السطح، حمام تقليدي ومسبح صغير.',
                ],
                'rooms' => [
                    [['fr' => 'Chambre Safran', 'en' => 'Saffron Room', 'ar' => 'غرفة الزعفران'], ['fr' => 'Lit double, vue sur le patio.', 'en' => 'Double bed, courtyard view.', 'ar' => 'سرير مزدوج، إطلالة على الفناء.'], 2, 4, 90000],
                    [['fr' => 'Suite Majorelle', 'en' => 'Majorelle Suite', 'ar' => 'جناح ماجوريل'], ['fr' => 'Suite avec salon et cheminée.', 'en' => 'Suite with lounge and fireplace.', 'ar' => 'جناح مع صالون ومدفأة.'], 3, 2, 160000],
                ],
            ],
            [
                'org' => self::ORG_HOTELS, 'name' => 'Atlas Sky Hotel', 'type' => PropertyType::Hotel, 'city' => 'Marrakech', 'stars' => 4,
                'address' => 'Avenue fictive 45, Guéliz, Marrakech', 'policy' => $mod, 'tax' => 3000,
                'amenities' => ['wifi', 'pool', 'spa', 'parking', 'restaurant', 'air_conditioning', 'airport_shuttle', 'accessible'],
                'description' => [
                    'fr' => 'Hôtel moderne du quartier de Guéliz avec piscine sur le toit et vue sur l\'Atlas. Idéal pour les familles et les voyages d\'affaires.',
                    'en' => 'Modern hotel in the Gueliz district with a rooftop pool and views of the Atlas. Ideal for families and business trips.',
                    'ar' => 'فندق عصري في حي جليز مع مسبح على السطح وإطلالة على الأطلس. مثالي للعائلات ورحلات العمل.',
                ],
                'rooms' => [
                    [['fr' => 'Chambre Classique', 'en' => 'Classic Room', 'ar' => 'غرفة كلاسيكية'], ['fr' => 'Deux lits ou lit double.', 'en' => 'Twin or double bed.', 'ar' => 'سريران أو سرير مزدوج.'], 2, 20, 75000],
                    [['fr' => 'Chambre Familiale', 'en' => 'Family Room', 'ar' => 'غرفة عائلية'], ['fr' => 'Pour quatre personnes.', 'en' => 'Sleeps four.', 'ar' => 'تتسع لأربعة أشخاص.'], 4, 6, 120000],
                ],
            ],
            [
                'org' => self::ORG_RIADS, 'name' => 'Dar Nour Bleu', 'type' => PropertyType::GuestHouse, 'city' => 'Chefchaouen', 'stars' => null,
                'address' => 'Rue fictive 3, Médina, Chefchaouen', 'policy' => $flex, 'tax' => 1500,
                'amenities' => ['wifi', 'breakfast', 'terrace'],
                'description' => [
                    'fr' => 'Maison d\'hôtes familiale dans les ruelles bleues, terrasse avec vue sur le Rif. Accueil chaleureux et cuisine maison.',
                    'en' => 'Family guest house in the blue lanes, with a terrace overlooking the Rif mountains. Warm welcome and home cooking.',
                    'ar' => 'دار ضيافة عائلية في الأزقة الزرقاء، مع سطح يطل على جبال الريف. استقبال حار وطبخ منزلي.',
                ],
                'rooms' => [
                    [['fr' => 'Chambre Indigo', 'en' => 'Indigo Room', 'ar' => 'الغرفة النيلية'], ['fr' => 'Lit double, salle d\'eau privée.', 'en' => 'Double bed, private shower room.', 'ar' => 'سرير مزدوج، حمام خاص.'], 2, 5, 55000],
                ],
            ],
            [
                'org' => self::ORG_HOTELS, 'name' => 'Hôtel Alizés Mogador', 'type' => PropertyType::Hotel, 'city' => 'Essaouira', 'stars' => 3,
                'address' => 'Boulevard fictif 8, Essaouira', 'policy' => $flex, 'tax' => 2000,
                'amenities' => ['wifi', 'restaurant', 'breakfast', 'family_rooms'],
                'description' => [
                    'fr' => 'Face à l\'océan, à deux pas des remparts. Parfait pour le kitesurf et les balades dans la médina classée.',
                    'en' => 'Facing the ocean, steps from the ramparts. Perfect for kitesurfing and strolls in the historic medina.',
                    'ar' => 'مقابل المحيط، على بعد خطوات من الأسوار. مثالي لركوب الأمواج والتجول في المدينة العتيقة.',
                ],
                'rooms' => [
                    [['fr' => 'Chambre Vue Océan', 'en' => 'Ocean View Room', 'ar' => 'غرفة مطلة على المحيط'], ['fr' => 'Balcon face à la mer.', 'en' => 'Balcony facing the sea.', 'ar' => 'شرفة مطلة على البحر.'], 2, 10, 68000],
                    [['fr' => 'Chambre Familiale', 'en' => 'Family Room', 'ar' => 'غرفة عائلية'], ['fr' => 'Pour quatre personnes.', 'en' => 'Sleeps four.', 'ar' => 'تتسع لأربعة أشخاص.'], 4, 3, 98000],
                ],
            ],
            [
                'org' => self::ORG_RIADS, 'name' => 'Riad Zellige', 'type' => PropertyType::Riad, 'city' => 'Fès', 'stars' => null,
                'address' => 'Derb fictif 27, Fès el-Bali', 'policy' => $mod, 'tax' => 2500,
                'amenities' => ['wifi', 'breakfast', 'terrace', 'hammam'],
                'description' => [
                    'fr' => 'Demeure du XIXe siècle restaurée, zelliges et bois de cèdre sculpté, au cœur de la plus grande médina piétonne du monde.',
                    'en' => 'A restored 19th-century house with zellige tiles and carved cedar, in the heart of the world\'s largest car-free medina.',
                    'ar' => 'دار مرممة من القرن التاسع عشر بزليج وخشب أرز منقوش، في قلب أكبر مدينة عتيقة خالية من السيارات في العالم.',
                ],
                'rooms' => [
                    [['fr' => 'Chambre Cèdre', 'en' => 'Cedar Room', 'ar' => 'غرفة الأرز'], ['fr' => 'Plafond en bois peint.', 'en' => 'Painted wooden ceiling.', 'ar' => 'سقف خشبي مزخرف.'], 2, 3, 80000],
                ],
            ],
            [
                'org' => self::ORG_HOTELS, 'name' => 'Kasbah Dunes d\'Or', 'type' => PropertyType::Kasbah, 'city' => 'Merzouga', 'stars' => null,
                'address' => 'Piste fictive de l\'erg Chebbi, Merzouga', 'policy' => $mod, 'tax' => 1500,
                'amenities' => ['wifi', 'pool', 'restaurant', 'breakfast', 'parking', 'terrace'],
                'description' => [
                    'fr' => 'Kasbah en pisé au pied des dunes, piscine face au désert. Départ des balades à dromadaire au coucher du soleil.',
                    'en' => 'Earthen kasbah at the foot of the dunes, pool facing the desert. Camel rides leave at sunset.',
                    'ar' => 'قصبة طينية عند سفح الكثبان، مسبح مطل على الصحراء. تنطلق جولات الجمال عند الغروب.',
                ],
                'rooms' => [
                    [['fr' => 'Chambre Désert', 'en' => 'Desert Room', 'ar' => 'غرفة الصحراء'], ['fr' => 'Vue sur les dunes.', 'en' => 'Dune view.', 'ar' => 'إطلالة على الكثبان.'], 2, 8, 70000],
                    [['fr' => 'Suite Nomade', 'en' => 'Nomad Suite', 'ar' => 'جناح الرحّالة'], ['fr' => 'Grande suite avec terrasse privée.', 'en' => 'Large suite with private terrace.', 'ar' => 'جناح واسع مع سطح خاص.'], 4, 2, 140000],
                ],
            ],
        ];
    }

    /** @return list<array<string, mixed>> */
    private static function excursions(): array
    {
        return [
            [
                'org' => self::ORG_TOURS, 'city' => 'Merzouga', 'hours' => 18, 'time' => '16:00', 'weekdays' => [1, 2, 3, 4, 5, 6, 7], 'capacity' => 14,
                'adult' => 85000, 'child' => 50000, 'policy' => CancellationPolicy::Moderate, 'includes' => ['camel_ride', 'camp_night', 'dinner', 'breakfast', 'guide'],
                'meetingPoint' => 'Accueil de la Kasbah Dunes d\'Or (fictive)',
                'title' => ['fr' => 'Nuit en bivouac dans l\'erg Chebbi', 'en' => 'Overnight desert camp in Erg Chebbi', 'ar' => 'ليلة في مخيم بعرق الشبي'],
                'description' => [
                    'fr' => 'Balade à dromadaire au coucher du soleil, dîner berbère autour du feu, nuit sous tente et lever de soleil sur les dunes.',
                    'en' => 'Camel ride at sunset, Berber dinner around the fire, a night in a tent and sunrise over the dunes.',
                    'ar' => 'جولة على ظهر الجمل عند الغروب، عشاء أمازيغي حول النار، ليلة في خيمة وشروق الشمس فوق الكثبان.',
                ],
            ],
            [
                'org' => self::ORG_TOURS, 'city' => 'Marrakech', 'hours' => 8, 'time' => '08:30', 'weekdays' => [1, 3, 5, 6], 'capacity' => 16,
                'adult' => 45000, 'child' => 25000, 'policy' => CancellationPolicy::Flexible, 'includes' => ['transport', 'guide', 'lunch'],
                'meetingPoint' => 'Prise en charge à votre hébergement à Marrakech',
                'title' => ['fr' => 'Vallée de l\'Ourika et cascades de Setti Fatma', 'en' => 'Ourika Valley and Setti Fatma waterfalls', 'ar' => 'وادي أوريكا وشلالات ستي فاطمة'],
                'description' => [
                    'fr' => 'Journée dans le Haut Atlas : villages berbères, randonnée facile jusqu\'aux cascades et déjeuner au bord de la rivière.',
                    'en' => 'A day in the High Atlas: Berber villages, an easy hike to the waterfalls and lunch by the river.',
                    'ar' => 'يوم في الأطلس الكبير: قرى أمازيغية، نزهة سهلة إلى الشلالات وغداء على ضفة النهر.',
                ],
            ],
            [
                'org' => self::ORG_TOURS, 'city' => 'Marrakech', 'hours' => 4, 'time' => '10:00', 'weekdays' => [2, 4, 6], 'capacity' => 8,
                'adult' => 60000, 'child' => 30000, 'policy' => CancellationPolicy::Flexible, 'includes' => ['lunch', 'tea'],
                'meetingPoint' => 'Riad Bab Saffron (fictif), Médina',
                'title' => ['fr' => 'Atelier de cuisine marocaine', 'en' => 'Moroccan cooking class', 'ar' => 'ورشة الطبخ المغربي'],
                'description' => [
                    'fr' => 'Visite du souk avec une cheffe, puis préparation d\'un tajine et de salades marocaines, dégustés ensemble.',
                    'en' => 'A market visit with a chef, then you cook a tagine and Moroccan salads, and eat them together.',
                    'ar' => 'زيارة السوق مع طاهية، ثم تحضير طاجين وسلطات مغربية وتناولها معًا.',
                ],
            ],
            [
                'org' => self::ORG_TOURS, 'city' => 'Fès', 'hours' => 4, 'time' => '09:30', 'weekdays' => [1, 2, 3, 4, 5, 6], 'capacity' => 10,
                'adult' => 35000, 'child' => 15000, 'policy' => CancellationPolicy::Flexible, 'includes' => ['guide', 'entrance_fees'],
                'meetingPoint' => 'Bab Boujloud, Fès',
                'title' => ['fr' => 'Visite guidée de la médina de Fès', 'en' => 'Guided tour of the Fez medina', 'ar' => 'جولة مصحوبة في مدينة فاس العتيقة'],
                'description' => [
                    'fr' => 'Les tanneries, la médersa Bou Inania et les ateliers d\'artisans, avec un guide officiel.',
                    'en' => 'The tanneries, the Bou Inania madrasa and craft workshops, with an official guide.',
                    'ar' => 'دار الدباغة والمدرسة البوعنانية وورشات الصناع التقليديين، مع مرشد رسمي.',
                ],
            ],
        ];
    }
}
