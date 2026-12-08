const button = document.getElementById('copy');
const status = document.getElementById('status');
button.addEventListener('click', async () => {
  button.disabled = true;
  status.textContent = '';
  try {
    const all = await chrome.cookies.getAll({ url: 'https://www.mercadolivre.com.br/afiliados/linkbuilder' });
    const allowed = all.filter((cookie) =>
      ['mercadolivre.com.br', '.mercadolivre.com.br', 'www.mercadolivre.com.br'].includes(cookie.domain) &&
      (!cookie.expirationDate || cookie.expirationDate > Date.now() / 1000));
    // Cookies de caminho mais específico têm precedência; cada nome sai uma vez.
    allowed.sort((a, b) => b.path.length - a.path.length || b.domain.length - a.domain.length);
    const unique = [...new Map(allowed.reverse().map((cookie) => [cookie.name, cookie])).values()];
    if (!unique.some((cookie) => cookie.name === 'ssid')) {
      status.textContent = 'Entre na sua conta e abra o gerador de links do Mercado Livre. Depois tente novamente.';
      return;
    }
    const cookies = unique.map(({ name, value, domain, expirationDate }) => ({ name, value, domain, expirationDate }));
    const value = JSON.stringify({ cookies });
    if (value.length > 24000) {
      status.textContent = 'A sessão excedeu o limite do Vorka. Não foi copiada.';
      return;
    }
    await navigator.clipboard.writeText(value);
    status.textContent = 'Sessão copiada. Cole no campo protegido do seu painel Vorka. Não compartilhe no chat.';
  } catch {
    status.textContent = 'Não foi possível copiar. Confira a permissão da extensão para o Mercado Livre.';
  } finally { button.disabled = false; }
});
