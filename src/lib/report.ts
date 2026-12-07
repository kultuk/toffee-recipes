// "דיווח על המתכון" on user recipes: asks what's wrong and sends it to the site owner
import { reportRecipe } from './api';

export function enableReport(button: HTMLButtonElement, slug: string) {
  button.addEventListener('click', async () => {
    const reason = prompt('מה הבעיה במתכון? (למשל: ספאם, תוכן פוגע, לא מתכון)');
    if (reason === null) return;
    button.disabled = true;
    const error = await reportRecipe(slug, reason);
    button.disabled = false;
    if (error) alert(error);
    else { button.textContent = 'תודה, הדיווח נשלח'; button.disabled = true; }
  });
}
