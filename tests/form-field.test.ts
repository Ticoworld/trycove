import {expect,it} from 'vitest';
import {formField} from '../lib/trials/form-field';

it('counts a line break the way the note box does, after a real browser-style upload',async()=>{
  const note='a\n'.repeat(600);
  const form=new FormData();
  form.set('note',note);
  const received=await new Request('http://localhost',{method:'POST',body:form}).formData();
  expect(formField(received,'note')).toBe(note);
  received.set('note',note.replaceAll('\n','\r\n'));
  expect(formField(received,'note')).toHaveLength(1200);
  expect(formField(received,'missing')).toBe('');
});
