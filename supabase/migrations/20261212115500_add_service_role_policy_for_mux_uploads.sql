create policy "Service role manages Mux upload records"
  on public.spotlight_mux_uploads
  for all
  to service_role
  using (true)
  with check (true);