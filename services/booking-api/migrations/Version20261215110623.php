<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Auto-generated Migration: Please modify to your needs!
 */
final class Version20261215110623 extends AbstractMigration
{
    public function getDescription(): string
    {
        return '';
    }

    public function up(Schema $schema): void
    {
        // this up() migration is auto-generated, please modify it to your needs
        $this->addSql('CREATE TABLE booking (id UUID NOT NULL, reference VARCHAR(12) NOT NULL, status VARCHAR(20) NOT NULL, version INT DEFAULT 1 NOT NULL, check_in DATE DEFAULT NULL, check_out DATE DEFAULT NULL, payment_id VARCHAR(64) DEFAULT NULL, paid_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL, refund_amount INT DEFAULT NULL, cancelled_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL, cancel_reason VARCHAR(300) DEFAULT NULL, updated_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL, locale VARCHAR(2) NOT NULL, kind VARCHAR(12) NOT NULL, org_id VARCHAR(64) NOT NULL, customer_id VARCHAR(64) NOT NULL, guest_name VARCHAR(120) NOT NULL, guest_email VARCHAR(254) NOT NULL, guest_phone VARCHAR(30) DEFAULT NULL, units SMALLINT NOT NULL, adults SMALLINT NOT NULL, children SMALLINT NOT NULL, subtotal INT NOT NULL, tourist_tax INT NOT NULL, total INT NOT NULL, price_breakdown JSON NOT NULL, cancellation_policy VARCHAR(20) NOT NULL, starts_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL, hold_expires_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL, special_requests VARCHAR(500) DEFAULT NULL, created_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL, property_id UUID DEFAULT NULL, room_type_id UUID DEFAULT NULL, departure_id UUID DEFAULT NULL, PRIMARY KEY (id))');
        $this->addSql('CREATE UNIQUE INDEX UNIQ_E00CEDDEAEA34913 ON booking (reference)');
        $this->addSql('CREATE INDEX idx_booking_customer ON booking (customer_id, created_at)');
        $this->addSql('CREATE INDEX idx_booking_org ON booking (org_id, status)');
        $this->addSql('CREATE INDEX idx_booking_hold ON booking (status, hold_expires_at)');
        $this->addSql('CREATE INDEX IDX_E00CEDDE549213EC ON booking (property_id)');
        $this->addSql('CREATE INDEX IDX_E00CEDDE296E3073 ON booking (room_type_id)');
        $this->addSql('CREATE INDEX IDX_E00CEDDE7704ED06 ON booking (departure_id)');
        $this->addSql('CREATE TABLE departure (id UUID NOT NULL, sold SMALLINT NOT NULL, status VARCHAR(12) NOT NULL, starts_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL, capacity SMALLINT NOT NULL, excursion_id UUID NOT NULL, PRIMARY KEY (id))');
        $this->addSql('CREATE INDEX idx_departure_start ON departure (excursion_id, starts_at)');
        $this->addSql('CREATE INDEX IDX_45E9C6714AB4296F ON departure (excursion_id)');
        $this->addSql('CREATE TABLE excursion (id UUID NOT NULL, slug VARCHAR(120) NOT NULL, status VARCHAR(20) NOT NULL, org_id VARCHAR(64) NOT NULL, title JSON NOT NULL, description JSON NOT NULL, city VARCHAR(80) NOT NULL, meeting_point VARCHAR(200) NOT NULL, duration_hours SMALLINT NOT NULL, includes JSON NOT NULL, price_adult INT NOT NULL, price_child INT NOT NULL, cancellation_policy VARCHAR(20) NOT NULL, PRIMARY KEY (id))');
        $this->addSql('CREATE UNIQUE INDEX UNIQ_9B08E72F989D9B62 ON excursion (slug)');
        $this->addSql('CREATE INDEX idx_excursion_city ON excursion (city, status)');
        $this->addSql('CREATE TABLE outbox_message (id UUID NOT NULL, published_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL, attempts SMALLINT NOT NULL, last_error VARCHAR(500) DEFAULT NULL, type VARCHAR(64) NOT NULL, payload JSON NOT NULL, occurred_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL, PRIMARY KEY (id))');
        $this->addSql('CREATE INDEX idx_outbox_pending ON outbox_message (published_at, occurred_at)');
        $this->addSql('CREATE TABLE property (id UUID NOT NULL, slug VARCHAR(120) NOT NULL, status VARCHAR(20) NOT NULL, updated_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL, org_id VARCHAR(64) NOT NULL, name VARCHAR(120) NOT NULL, type VARCHAR(20) NOT NULL, city VARCHAR(80) NOT NULL, address VARCHAR(200) NOT NULL, description JSON NOT NULL, stars SMALLINT DEFAULT NULL, amenities JSON NOT NULL, cancellation_policy VARCHAR(20) NOT NULL, tourist_tax_per_adult_night INT NOT NULL, check_in_time VARCHAR(5) NOT NULL, check_out_time VARCHAR(5) NOT NULL, PRIMARY KEY (id))');
        $this->addSql('CREATE UNIQUE INDEX UNIQ_8BF21CDE989D9B62 ON property (slug)');
        $this->addSql('CREATE INDEX idx_property_city ON property (city, status)');
        $this->addSql('CREATE INDEX idx_property_org ON property (org_id)');
        $this->addSql('CREATE TABLE room_night (id UUID NOT NULL, sold SMALLINT NOT NULL, closed BOOLEAN NOT NULL, night DATE NOT NULL, allotment SMALLINT NOT NULL, price INT NOT NULL, room_type_id UUID NOT NULL, PRIMARY KEY (id))');
        $this->addSql('CREATE UNIQUE INDEX uniq_room_night ON room_night (room_type_id, night)');
        $this->addSql('CREATE INDEX IDX_5B66AE3C296E3073 ON room_night (room_type_id)');
        $this->addSql('CREATE TABLE room_type (id UUID NOT NULL, active BOOLEAN NOT NULL, name JSON NOT NULL, description JSON NOT NULL, max_guests SMALLINT NOT NULL, total_units SMALLINT NOT NULL, base_price INT NOT NULL, property_id UUID NOT NULL, PRIMARY KEY (id))');
        $this->addSql('CREATE INDEX IDX_EFDABD4D549213EC ON room_type (property_id)');
        $this->addSql('ALTER TABLE booking ADD CONSTRAINT FK_E00CEDDE549213EC FOREIGN KEY (property_id) REFERENCES property (id)');
        $this->addSql('ALTER TABLE booking ADD CONSTRAINT FK_E00CEDDE296E3073 FOREIGN KEY (room_type_id) REFERENCES room_type (id)');
        $this->addSql('ALTER TABLE booking ADD CONSTRAINT FK_E00CEDDE7704ED06 FOREIGN KEY (departure_id) REFERENCES departure (id)');
        $this->addSql('ALTER TABLE departure ADD CONSTRAINT FK_45E9C6714AB4296F FOREIGN KEY (excursion_id) REFERENCES excursion (id) ON DELETE CASCADE NOT DEFERRABLE');
        $this->addSql('ALTER TABLE room_night ADD CONSTRAINT FK_5B66AE3C296E3073 FOREIGN KEY (room_type_id) REFERENCES room_type (id) ON DELETE CASCADE NOT DEFERRABLE');
        $this->addSql('ALTER TABLE room_type ADD CONSTRAINT FK_EFDABD4D549213EC FOREIGN KEY (property_id) REFERENCES property (id) NOT DEFERRABLE');
    }

    public function down(Schema $schema): void
    {
        // this down() migration is auto-generated, please modify it to your needs
        $this->addSql('ALTER TABLE booking DROP CONSTRAINT FK_E00CEDDE549213EC');
        $this->addSql('ALTER TABLE booking DROP CONSTRAINT FK_E00CEDDE296E3073');
        $this->addSql('ALTER TABLE booking DROP CONSTRAINT FK_E00CEDDE7704ED06');
        $this->addSql('ALTER TABLE departure DROP CONSTRAINT FK_45E9C6714AB4296F');
        $this->addSql('ALTER TABLE room_night DROP CONSTRAINT FK_5B66AE3C296E3073');
        $this->addSql('ALTER TABLE room_type DROP CONSTRAINT FK_EFDABD4D549213EC');
        $this->addSql('DROP TABLE booking');
        $this->addSql('DROP TABLE departure');
        $this->addSql('DROP TABLE excursion');
        $this->addSql('DROP TABLE outbox_message');
        $this->addSql('DROP TABLE property');
        $this->addSql('DROP TABLE room_night');
        $this->addSql('DROP TABLE room_type');
    }
}
