<?php

declare(strict_types=1);

namespace App\Http;

use App\Domain\LocalizedText;
use App\Entity\Booking;
use App\Entity\Departure;
use App\Entity\Excursion;
use App\Entity\Property;
use App\Entity\RoomNight;
use App\Entity\Review;
use App\Entity\RoomType;
use App\Entity\PromoCode;

/**
 * Explicit output shapes. Entities are never serialized wholesale, so adding a
 * column can never leak it to clients by accident. Amounts are in centimes of MAD.
 */
final class Presenter
{
    /** @return array<string, mixed> */
    public static function property(Property $p, string $locale, bool $withDetails = false): array
    {
        $data = [
            'id' => $p->getId()->toRfc4122(),
            'slug' => $p->getSlug(),
            'name' => $p->getName(),
            'type' => $p->getType()->value,
            'city' => $p->getCity(),
            'stars' => $p->getStars(),
            'amenities' => $p->getAmenities(),
            'cancellationPolicy' => $p->getCancellationPolicy()->value,
        ];
        if ($withDetails) {
            $data += [
                'address' => $p->getAddress(),
                'description' => LocalizedText::in($p->getDescription(), $locale),
                'checkInTime' => $p->getCheckInTime(),
                'checkOutTime' => $p->getCheckOutTime(),
                'touristTaxPerAdultNight' => $p->getTouristTaxPerAdultNight(),
            ];
        }

        return $data;
    }

    /** @return array<string, mixed> */
    public static function partnerProperty(Property $p): array
    {
        return self::property($p, 'fr', true) + [
            'orgId' => $p->getOrgId(),
            'status' => $p->getStatus()->value,
            'descriptions' => $p->getDescription(),
            'updatedAt' => $p->getUpdatedAt()->format(\DATE_ATOM),
            'roomTypes' => array_map(self::partnerRoomType(...), $p->getRoomTypes()->toArray()),
        ];
    }

    /**
     * @param array{free: int, total: int|null}|null $availability for the searched dates
     *
     * @return array<string, mixed>
     */
    public static function roomType(RoomType $t, string $locale, ?array $availability = null): array
    {
        return [
            'id' => $t->getId()->toRfc4122(),
            'name' => LocalizedText::in($t->getName(), $locale),
            'description' => LocalizedText::in($t->getDescription(), $locale),
            'maxGuests' => $t->getMaxGuests(),
            'basePrice' => $t->getBasePrice(),
            'available' => $availability['free'] ?? null,
            'totalPrice' => $availability['total'] ?? null,
        ];
    }

    /** @return array<string, mixed> */
    public static function partnerRoomType(RoomType $t): array
    {
        return [
            'id' => $t->getId()->toRfc4122(),
            'name' => $t->getName(),
            'description' => $t->getDescription(),
            'maxGuests' => $t->getMaxGuests(),
            'totalUnits' => $t->getTotalUnits(),
            'basePrice' => $t->getBasePrice(),
            'active' => $t->isActive(),
        ];
    }

    /** @return array<string, mixed> */
    public static function night(RoomNight $n): array
    {
        return [
            'date' => $n->getNight()->format('Y-m-d'),
            'price' => $n->getPrice(),
            'allotment' => $n->getAllotment(),
            'sold' => $n->getSold(),
            'closed' => $n->isClosed(),
            'available' => $n->available(),
        ];
    }

    /** @return array<string, mixed> */
    public static function excursion(Excursion $e, string $locale, bool $withDetails = false): array
    {
        $data = [
            'id' => $e->getId()->toRfc4122(),
            'slug' => $e->getSlug(),
            'title' => LocalizedText::in($e->getTitle(), $locale),
            'city' => $e->getCity(),
            'durationHours' => $e->getDurationHours(),
            'priceAdult' => $e->getPriceAdult(),
            'priceChild' => $e->getPriceChild(),
            'includes' => $e->getIncludes(),
            'cancellationPolicy' => $e->getCancellationPolicy()->value,
        ];
        if ($withDetails) {
            $data += [
                'description' => LocalizedText::in($e->getDescription(), $locale),
                'meetingPoint' => $e->getMeetingPoint(),
            ];
        }

        return $data;
    }

    /** @return array<string, mixed> */
    public static function partnerExcursion(Excursion $e): array
    {
        return self::excursion($e, 'fr', true) + [
            'orgId' => $e->getOrgId(),
            'status' => $e->getStatus()->value,
            'titles' => $e->getTitle(),
            'descriptions' => $e->getDescription(),
        ];
    }

    /** @return array<string, mixed> */
    public static function departure(Departure $d, bool $forPartner = false): array
    {
        $data = [
            'id' => $d->getId()->toRfc4122(),
            'startsAt' => $d->getStartsAt()->format(\DATE_ATOM),
            'seatsLeft' => $d->seatsLeft(),
            'status' => $d->getStatus(),
        ];
        if ($forPartner) {
            $data += ['capacity' => $d->getCapacity(), 'sold' => $d->getSold()];
        }

        return $data;
    }

    /**
     * @param list<string> $allowedTransitions
     *
     * @return array<string, mixed>
     */
    public static function booking(Booking $b, string $locale = 'fr', array $allowedTransitions = [], bool $forPartner = false): array
    {
        $data = [
            'id' => $b->getId()->toRfc4122(),
            'reference' => $b->getReference(),
            'kind' => $b->getKind()->value,
            'status' => $b->getStatus(),
            'version' => $b->getVersion(),
            'title' => $b->itemTitle($locale),
            'city' => $b->getProperty()?->getCity() ?? $b->getDeparture()?->getExcursion()->getCity(),
            'checkIn' => $b->getCheckIn()?->format('Y-m-d'),
            'checkOut' => $b->getCheckOut()?->format('Y-m-d'),
            'nights' => $b->nights(),
            'startsAt' => $b->getStartsAt()->format(\DATE_ATOM),
            'units' => $b->getUnits(),
            'adults' => $b->getAdults(),
            'children' => $b->getChildren(),
            'guest' => ['name' => $b->getGuestName(), 'email' => $b->getGuestEmail(), 'phone' => $b->getGuestPhone()],
            'specialRequests' => $b->getSpecialRequests(),
            'subtotal' => $b->getSubtotal(),
            'promoCode' => $b->getPromoCode(),
            'discount' => $b->getDiscount(),
            'touristTax' => $b->getTouristTax(),
            'total' => $b->getTotal(),
            'currency' => 'MAD',
            'cancellationPolicy' => $b->getCancellationPolicy()->value,
            'holdExpiresAt' => \App\Domain\BookingStatus::HELD === $b->getStatus() ? $b->getHoldExpiresAt()->format(\DATE_ATOM) : null,
            'paidAt' => $b->getPaidAt()?->format(\DATE_ATOM),
            'refundAmount' => $b->getRefundAmount(),
            'cancelledAt' => $b->getCancelledAt()?->format(\DATE_ATOM),
            'createdAt' => $b->getCreatedAt()->format(\DATE_ATOM),
            'property' => null === $b->getProperty() ? null : ['id' => $b->getProperty()->getId()->toRfc4122(), 'slug' => $b->getProperty()->getSlug(), 'name' => $b->getProperty()->getName()],
            'departure' => null === $b->getDeparture() ? null : ['id' => $b->getDeparture()->getId()->toRfc4122(), 'excursionSlug' => $b->getDeparture()->getExcursion()->getSlug()],
        ];
        if ($forPartner) {
            $data['allowedTransitions'] = $allowedTransitions;
            $data['cancelReason'] = $b->getCancelReason();
            $data['priceBreakdown'] = $b->getPriceBreakdown();
        }

        return $data;
    }

    /** @return array<string, mixed> */
    public static function review(Review $r, bool $forPartner = false): array
    {
        $data = [
            'id' => $r->getId()->toRfc4122(),
            'author' => $r->getAuthorName(),
            'rating' => $r->getRating(),
            'comment' => $r->getComment(),
            'locale' => $r->getLocale(),
            'createdAt' => $r->getCreatedAt()->format(\DATE_ATOM),
            'reply' => $r->getPartnerReply(),
            'repliedAt' => $r->getRepliedAt()?->format(\DATE_ATOM),
        ];
        if ($forPartner) {
            $data += [
                'status' => $r->getStatus(),
                'bookingReference' => $r->getBooking()->getReference(),
                'title' => $r->getBooking()->itemTitle('fr'),
                'propertyId' => $r->getProperty()?->getId()->toRfc4122(),
                'analysis' => $r->getAnalysis(),
            ];
        }

        return $data;
    }

    /** @return array<string, mixed> */
    public static function promoCode(PromoCode $c): array
    {
        return [
            'id' => $c->getId()->toRfc4122(),
            'code' => $c->getCode(),
            'orgId' => $c->getOrgId(),
            'percentOff' => $c->getPercentOff(),
            'validFrom' => $c->getValidFrom()->format('Y-m-d'),
            'validUntil' => $c->getValidUntil()->format('Y-m-d'),
            'maxRedemptions' => $c->getMaxRedemptions(),
            'redemptions' => $c->getRedemptions(),
            'minNights' => $c->getMinNights(),
            'active' => $c->isActive(),
        ];
    }
}
