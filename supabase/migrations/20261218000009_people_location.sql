-- Domicile des membres (élèves, étudiants, personnel) : province de la RDC, ville / commune, adresse.
alter table public.people
  add column province text check (province is null or province in (
    'Bas-Uele', 'Équateur', 'Haut-Katanga', 'Haut-Lomami', 'Haut-Uele', 'Ituri', 'Kasaï', 'Kasaï-Central',
    'Kasaï-Oriental', 'Kinshasa', 'Kongo-Central', 'Kwango', 'Kwilu', 'Lomami', 'Lualaba', 'Mai-Ndombe',
    'Maniema', 'Mongala', 'Nord-Kivu', 'Nord-Ubangi', 'Sankuru', 'Sud-Kivu', 'Sud-Ubangi', 'Tanganyika',
    'Tshopo', 'Tshuapa')),
  add column city text check (city is null or char_length(trim(city)) between 1 and 80),
  add column address text check (address is null or char_length(address) <= 200);
