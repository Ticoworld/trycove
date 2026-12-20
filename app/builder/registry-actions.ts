'use server';

import {redirect} from 'next/navigation';
import {z} from 'zod';
import {requireUser} from '../../lib/authorization';
import {registerProduct, updateProduct} from '../../lib/builder-registry';
import {refreshPublicData} from '../../lib/public-cache';

function details(form: FormData) {
  return {
    name: form.get('name'), description: form.get('description'),
    website: form.get('website'), repository: form.get('repository'),
  };
}

function message(error: unknown) {
  if (error instanceof z.ZodError) return 'Check the product name, description and links. Use HTTPS links.';
  if (error instanceof Error && [
    'You have reached the limit of 10 registered products.',
    'This listing is suspended pending organizer review.',
  ].includes(error.message)) return error.message;
  return 'Could not save this listing. Check your access and try again.';
}

export async function registerProductAction(_: string, form: FormData) {
  let id: string;
  try {
    const user = await requireUser();
    id = await registerProduct(user.id, details(form));
  } catch (error) { return message(error); }
  refreshPublicData();
  redirect('/builder/' + id);
}

export async function updateProductAction(_: string, form: FormData) {
  let id: string;
  try {
    const user = await requireUser();
    id = z.string().max(200).parse(form.get('projectId'));
    const operation = z.enum(['save', 'publish', 'unpublish']).parse(form.get('operation'));
    await updateProduct(user.id, id, operation, details(form));
  } catch (error) { return message(error); }
  refreshPublicData();
  redirect('/builder/' + encodeURIComponent(id) + '?listing=saved');
}
