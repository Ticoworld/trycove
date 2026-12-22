import type {projects} from '../../lib/schema';

export function ProductFields({product}: {product?: typeof projects.$inferSelect}) {
  return <>
    <label>Product name <input name="name" defaultValue={product?.name} minLength={2} maxLength={80} required/></label>
    <label>What it does <small>One or two sentences, for someone who has never heard of it.</small><textarea name="description" defaultValue={product?.description} minLength={15} maxLength={600} rows={3} required placeholder="e.g. A wallet that lets two people share one spending budget."/></label>
    <label>Website (optional) <input type="url" name="website" defaultValue={product?.website ?? ''} placeholder="https://" maxLength={500}/></label>
    <label>Code on GitHub (optional) <input type="url" name="repository" defaultValue={product?.repository ?? ''} placeholder="https://github.com/owner/repository" maxLength={200}/></label>
  </>;
}
