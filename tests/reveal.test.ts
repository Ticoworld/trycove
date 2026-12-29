import {expect,it} from 'vitest';
import {revealBy} from '../app/trials/reveal';

const view={top:16,bottom:796};

it('leaves alone what the tester can already see',()=>{
  expect(revealBy({top:100,bottom:400},view)).toBe(0);
  expect(revealBy({top:58,bottom:3000},view,'start')).toBe(0);
});

it('scrolls just far enough, and never past the start of a tall box',()=>{
  expect(revealBy({top:700,bottom:900},view)).toBe(104);
  expect(revealBy({top:700,bottom:2700},view)).toBe(684);
  expect(revealBy({top:-300,bottom:-100},view)).toBe(-316);
});

it('starts a new step at its heading from anywhere on the page',()=>{
  expect(revealBy({top:-900,bottom:200},view,'start')).toBe(-916);
  expect(revealBy({top:900,bottom:1500},view,'start')).toBe(884);
});
