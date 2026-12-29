/** One text field from a form. Browsers send each line break as two characters, but count it as one while the tester types. */
export function formField(form:FormData,name:string) {
  const value=form.get(name);
  return typeof value==='string'?value.replaceAll('\r\n','\n'):'';
}
