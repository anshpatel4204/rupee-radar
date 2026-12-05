// Show / hide toggle for password fields.
//
// Markup:
//   <div class="password-field">
//     <input id="password" type="password" …>
//     <button type="button" class="password-toggle" data-password-toggle="password"
//             aria-controls="password" aria-pressed="false" aria-label="Show password">…icons…</button>
//   </div>
//
// The button keeps one label and uses aria-pressed for its state, so screen
// readers announce "Show password, toggle button, pressed / not pressed".

export function initPasswordToggles() {
  for (const button of document.querySelectorAll('[data-password-toggle]')) {
    const input = document.getElementById(button.dataset.passwordToggle);
    if (!input) continue;

    button.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      button.setAttribute('aria-pressed', String(show));

      // Return focus to the field with the caret at the end of the text.
      input.focus({ preventScroll: true });
      const end = input.value.length;
      input.setSelectionRange(end, end);
    });
  }
}
