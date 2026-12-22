import { z } from 'zod';

export const optionalText = z.string().trim().max(255, 'tooLong');

export const requiredText = optionalText.min(1, 'required');

export const billingAddressShape = {
  street: requiredText,
  postalCode: requiredText,
  city: requiredText,
  country: requiredText,
};
