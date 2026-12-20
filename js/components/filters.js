import { html } from '../utils/html.js';

/**
 * A row of mutually exclusive filter chips, built on native radio inputs so
 * keyboard and screen-reader behaviour come for free.
 *
 * With `multiple`, chips are checkboxes and `value` is an array of selected values;
 * `wrap` lays chips out in lines instead of one scrolling row.
 *
 * @param {{ name: string, legend: string, value: string|string[], hideLegend?: boolean,
 *           multiple?: boolean, wrap?: boolean,
 *           options: { value: string, label: string }[] }} opts
 */
export function chipGroup({ name, legend, value, options, hideLegend = false, multiple = false, wrap = false }) {
  const isChecked = (v) => (multiple ? [].concat(value).includes(v) : v === value);
  return html`
    <fieldset class="chip-group ${hideLegend ? 'chip-group--bare' : ''} ${wrap ? 'chip-group--wrap' : ''}">
      <legend class="chip-group__legend ${hideLegend ? 'visually-hidden' : ''}">${legend}</legend>
      <div class="chip-group__options">
        ${options.map((o) => html`
          <label class="chip">
            <input class="chip__input" type="${multiple ? 'checkbox' : 'radio'}" name="${name}" value="${o.value}" ${isChecked(o.value) ? 'checked' : ''}>
            <span class="chip__label">${o.label}</span>
          </label>`)}
      </div>
    </fieldset>`;
}

/**
 * A compact dropdown styled like a chip ("Newest ▾") for secondary filters.
 * @param {{ name: string, label: string, value: string, options: { value: string, label: string }[] }} opts
 */
export function selectChip({ name, label, value, options }) {
  return html`
    <label class="select-chip">
      <span class="visually-hidden">${label}</span>
      <select class="select-chip__select" name="${name}">
        ${options.map((o) => html`<option value="${o.value}" ${o.value === value ? 'selected' : ''}>${o.label}</option>`)}
      </select>
      <svg class="select-chip__chevron" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </label>`;
}
