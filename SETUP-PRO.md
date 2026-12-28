# MegaMatch PRO — homologação
Direitos protegidos por 3rd Generation.

Esta ramificação é de desenvolvimento. Não promover para main antes da aprovação comercial e dos testes ponta a ponta. A versão atual das 12 modalidades não muda.

## Contas necessárias
1. Supabase: criar projeto dedicado de teste. Executar supabase/schema.sql no SQL Editor. Habilitar confirmação de e-mail e configurar Site URL e Redirect URLs somente para a origem de prévia correta (incluindo /pro.html e /pro.html?recover=1). Configurar SMTP antes de abertura pública.
2. Mercado Pago Developers: criar aplicação de assinaturas, obter aprovação do cadastro e confirmar aceitação do serviço de análise estatística de loterias (não é operadora de apostas). Usar ambiente e usuários de teste conforme orientação do provedor. Nunca colocar tokens no GitHub.
3. Cloudflare Pages: Settings > Variables and Secrets, ambiente Preview. Variáveis SUPABASE_URL, SUPABASE_ANON_KEY, MM_PUBLIC_ORIGIN (origem exata). Segredos SUPABASE_SERVICE_ROLE_KEY, MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET. As chaves de serviço jamais são retornadas ao navegador. Configurar também MM_CHECKOUT_MODE=test, MM_CHECKOUT_ENABLED=false. Somente após confirmar ambiente de teste, MM_TEST_APPROVED=true e MM_CHECKOUT_ENABLED=true. Não reutilizar DB ou credenciais de produção no preview.
4. Configurar no Mercado Pago Webhooks para https://ORIGEM/api/webhook, eventos subscription_preapproval e subscription_authorized_payment. Verificar HMAC, expiração do timestamp, consulta autenticada e retorno de checkout. Testar pagamentos aprovados, pendentes, recusados, estornados, renovação, cancelamento e alertas. A aprovação do checkout não libera PRO sem consulta de pagamento aprovado. Limitar tráfego mediante políticas do Cloudflare e Supabase.
5. Executar testes de isolamento entre usuários, recuperação de senha, confirmação de e-mail, exportação, remoção, faturamento duplicado e comportamento quando falta configuração. A prévia não pode cobrar até habilitação explícita. Nenhum mecanismo de desbloqueio via parâmetro URL.
6. Para produção, revisar segurança, política de privacidade/LGPD, identificação comercial, suporte, cancelamento e termos com responsável; validar preços e eventual tributação. Usar outro projeto Supabase e credenciais específicas. Configurar MM_CHECKOUT_MODE=live, MM_LIVE_APPROVED e MM_CHECKOUT_ENABLED apenas após aprovação expressa. Remover publicidade prometida até haver aprovação/rede configurada. Migrar o endereço comercial para Cloudflare, não hospedar SaaS comercial no GitHub Pages.
7. Pendências operacionais: acompanhar solicitações em estado creating (falha após criação externa pode exigir reconciliação manual por external_reference), suporte ao reembolso, política de retenção/eliminação e paginação de histórico. O painel administrativo comercial e a conferência histórica dos sorteios ainda serão desenvolvidos; isso não faz parte desta primeira prévia.

## Recursos
- Navegação para área PRO, login/cadastro/recuperação por e-mail, planos fixos no servidor de R$ 9,90 mensais e R$ 79,90 anuais.
- Checkout hospedado pelo Mercado Pago; registros privados segregados por usuário, orçamento de gastos e impressão em PDF.
- Sem anúncios, sem apostas e sem pagamentos configurados nesta versão.
