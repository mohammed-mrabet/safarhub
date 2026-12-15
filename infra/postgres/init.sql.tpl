-- One database and one least-privilege role per service ("database per service").
-- The gateway cannot read bookings; the booking API cannot read password hashes;
-- only the payments service sees payments.
CREATE ROLE gateway LOGIN PASSWORD :'gateway_password';
CREATE ROLE booking LOGIN PASSWORD :'booking_password';
CREATE ROLE payments LOGIN PASSWORD :'payments_password';
CREATE DATABASE gateway OWNER gateway;
CREATE DATABASE booking OWNER booking;
CREATE DATABASE payments OWNER payments;
REVOKE ALL ON DATABASE gateway FROM PUBLIC;
REVOKE ALL ON DATABASE booking FROM PUBLIC;
REVOKE ALL ON DATABASE payments FROM PUBLIC;
