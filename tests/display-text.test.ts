import {expect, it} from 'vitest';
import {displayOpportunityText} from '../app/opportunities/display-text';

it('drops list marks and the category a team filed its request under', () => {
  expect(displayOpportunityText('- **User experience:** Is it clear who owns the account?')).toBe('Is it clear who owns the account?');
  expect(displayOpportunityText('Feature request: Add a filter')).toBe('Add a filter');
});

it('keeps product names and ordinary sentences as written', () => {
  expect(displayOpportunityText('ShareCut: evaluates FiberFlow')).toBe('ShareCut: evaluates FiberFlow');
  expect(displayOpportunityText('ckb-cycle-tools seeks testers')).toBe('ckb-cycle-tools seeks testers');
  expect(displayOpportunityText('Security review wanted for the lock')).toBe('Security review wanted for the lock');
});
