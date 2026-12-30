export const carrierBusinessFields=[
 ['registration_country','carrierRegistrationCountry'],
 ['registration_number','carrierRegistrationNumber'],
 ['tax_number','carrierTaxNumber'],
 ['licence_number','carrierLicenceNumber']
] as const;

export const carrierBusinessColumns='registration_country,registration_number,tax_number,licence_number';

export function carrierBusinessComplete(company?:Record<string,unknown>|null) {
 return Boolean(company?.registration_country && company.registration_number && company.tax_number);
}
