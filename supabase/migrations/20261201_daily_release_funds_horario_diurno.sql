-- Repasse automático passa da meia-noite (03:00 UTC) para 10:00 BRT (13:00 UTC).
-- Motivo: a Asaas recusa Pix acima do limite noturno por transação (visto em produção:
-- R$ 3.500), e o repasse ficou travado de 23/11 a 01/12/2026.
-- Só altera o horário; o comando do job (com a credencial) permanece o mesmo.
DO $$
DECLARE
  v_jobid bigint;
BEGIN
  SELECT jobid INTO v_jobid FROM cron.job WHERE jobname = 'daily-release-funds';
  IF v_jobid IS NULL THEN
    RAISE EXCEPTION 'cron daily-release-funds nao encontrado';
  END IF;
  PERFORM cron.alter_job(job_id := v_jobid, schedule := '0 13 * * *');
END $$;
