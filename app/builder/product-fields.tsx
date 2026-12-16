import type {projects} from '../../lib/schema';

export function ProductFields({product}: {product?: typeof projects.$inferSelect}) {
  return <>
    <label>Product name <input name="name" defaultValue={product?.name} minLength={2} maxLength={80} required/></label>
    <label>Description <textarea name="description" defaultValue={product?.description} minLength={15} maxLength={600} rows={4} required/></label>
    <label>Website (optional) <input type="url" name="website" defaultValue={product?.website ?? ''} placeholder="https://" maxLength={500}/></label>
    <label>GitHub repository (optional) <input type="url" name="repository" defaultValue={product?.repository ?? ''} placeholder="https://github.com/owner/repository" maxLength={200}/></label>
  </>;
}
