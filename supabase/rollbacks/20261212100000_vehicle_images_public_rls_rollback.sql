DROP POLICY IF EXISTS "vehicle images follow vehicle access" ON public.vehicle_images;
CREATE POLICY "vehicle images follow vehicle access"
  ON public.vehicle_images
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.vehicles v
      WHERE v.id = vehicle_id
        AND (
          v.status = 'approved'
          OR app_private.is_org_member(v.organization_id)
          OR app_private.is_platform_admin()
        )
    )
  );
