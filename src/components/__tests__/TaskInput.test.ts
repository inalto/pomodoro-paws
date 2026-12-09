import { afterEach, describe, expect, it } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import TaskInput from '@/components/TaskInput.vue';
import { t } from '@/i18n';

let wrapper: VueWrapper | undefined;
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
});

function render(props: Record<string, unknown> = {}) {
  wrapper = mount(TaskInput, { attachTo: document.body, props: { task: '', ...props } });
  return wrapper;
}

describe('TaskInput', () => {
  it('asks "Cosa farai in questa sessione?" in a labelled, optional field capped at 120 characters', () => {
    const w = render();
    const input = w.find('[data-test="task-input"]');
    const label = w.find('label');
    expect(label.text()).toContain('Cosa farai in questa sessione?');
    expect(label.attributes('for')).toBe(input.attributes('id'));
    expect(input.attributes('maxlength')).toBe('120');
    expect(input.attributes('required')).toBeUndefined();
  });

  it('saves the trimmed text on change, once', async () => {
    const w = render();
    const input = w.find('[data-test="task-input"]');
    await input.setValue('  Scrivere la relazione  ');
    await input.trigger('change');
    await input.trigger('blur');
    expect(w.emitted('save')).toEqual([['Scrivere la relazione']]);
  });

  it('saves on Enter and on blur', async () => {
    const w = render();
    const input = w.find('[data-test="task-input"]');
    (input.element as HTMLInputElement).value = 'Uno';
    await input.trigger('input');
    await input.trigger('keydown', { key: 'Enter' });
    expect(w.emitted('save')).toEqual([['Uno']]);

    await w.setProps({ task: 'Uno' });
    (input.element as HTMLInputElement).value = 'Due';
    await input.trigger('input');
    await input.trigger('blur');
    expect(w.emitted('save')).toEqual([['Uno'], ['Due']]);
  });

  it('does not save when nothing changed, and can clear the task', async () => {
    const w = render({ task: 'Leggere' });
    const input = w.find('[data-test="task-input"]');
    expect((input.element as HTMLInputElement).value).toBe('Leggere');
    await input.trigger('blur');
    expect(w.emitted('save')).toBeUndefined();
    await input.setValue('   ');
    await input.trigger('change');
    expect(w.emitted('save')).toEqual([['']]);
  });

  it('caps what it saves at 120 characters', async () => {
    const w = render();
    const input = w.find('[data-test="task-input"]');
    await input.setValue('x'.repeat(300));
    await input.trigger('change');
    expect((w.emitted('save')?.[0][0] as string).length).toBe(120);
  });

  it('offers the recent tasks as suggestions', () => {
    const w = render({ suggestions: ['Email', 'Capitolo 3'] });
    const input = w.find('[data-test="task-input"]');
    const list = w.find('datalist');
    expect(input.attributes('list')).toBe(list.attributes('id'));
    expect(list.findAll('option').map((o) => o.attributes('value'))).toEqual(['Email', 'Capitolo 3']);
  });

  it('follows the task stored by the core while the field is not being edited', async () => {
    const w = render({ task: 'Prima' });
    await w.setProps({ task: 'Dopo' });
    expect((w.find('[data-test="task-input"]').element as HTMLInputElement).value).toBe('Dopo');
  });

  it('while locked shows the task as plain text with an edit button', () => {
    const w = render({ task: 'Ripassare', locked: true });
    expect(w.find('[data-test="task-input"]').exists()).toBe(false);
    expect(w.find('[data-test="task-text"]').text()).toBe('Ripassare');
    expect(w.find('[data-test="task-edit"]').attributes('aria-label')).toBe(t.timer.task.edit);
  });

  it('renders a task containing HTML literally', () => {
    const w = render({ task: '<b>grassetto</b> <img src=x onerror=alert(1)>', locked: true });
    const text = w.find('[data-test="task-text"]');
    expect(text.text()).toBe('<b>grassetto</b> <img src=x onerror=alert(1)>');
    expect(text.find('b').exists()).toBe(false);
    expect(w.find('img').exists()).toBe(false);
    expect(text.element.children).toHaveLength(0);
  });

  it('while locked with no task offers to add one', () => {
    const w = render({ task: '', locked: true });
    expect(w.find('[data-test="task-text"]').text()).toBe(t.timer.task.none);
    expect(w.find('[data-test="task-edit"]').attributes('aria-label')).toBe(t.timer.task.add);
  });

  it('the edit button opens the field with the focus in it; Enter saves and goes back to the text', async () => {
    const w = render({ task: 'Ripassare', locked: true });
    await w.find('[data-test="task-edit"]').trigger('click');
    const input = w.find('[data-test="task-input"]');
    expect(document.activeElement).toBe(input.element);

    await input.setValue('Ripassare il capitolo 4');
    await input.trigger('keydown', { key: 'Enter' });
    expect(w.emitted('save')).toEqual([['Ripassare il capitolo 4']]);
    expect(w.find('[data-test="task-input"]').exists()).toBe(false);
    expect(document.activeElement).toBe(w.find('[data-test="task-edit"]').element);
  });

  it('Esc abandons the edit while locked', async () => {
    const w = render({ task: 'Ripassare', locked: true });
    await w.find('[data-test="task-edit"]').trigger('click');
    const input = w.find('[data-test="task-input"]');
    // Typing only: no `change` yet (setValue would fire one, as leaving the field does).
    (input.element as HTMLInputElement).value = 'Altro';
    await input.trigger('input');
    await input.trigger('keydown', { key: 'Escape' });
    expect(w.emitted('save')).toBeUndefined();
    expect(w.find('[data-test="task-text"]').text()).toBe('Ripassare');
  });
});
