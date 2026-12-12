-- Ensure public/anon visitors can read approved vehicle images for approved, non-deleted listings,
-- and guarantee public read access on the vehicle-images storage bucket.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'vehicle-images',
  'vehicle-images',
  true,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
  SET public = true;

DROP POLICY IF EXISTS "public reads approved vehicle images" ON storage.objects;
CREATE POLICY "public reads approved vehicle images"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'vehicle-images');

DROP POLICY IF EXISTS "vehicle images follow vehicle access" ON public.vehicle_images;
CREATE POLICY "vehicle images follow vehicle access"
  ON public.vehicle_images
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.vehicles v
      JOIN public.organizations o ON o.id = v.organization_id
      JOIN public.branches b ON b.id = v.branch_id
      WHERE v.id = vehicle_images.vehicle_id
        AND (
          (
            vehicle_images.approved = true
            AND v.status = 'approved'::public.approval_status
            AND COALESCE(v.is_deleted, false) = false
            AND o.status = 'approved'::public.approval_status
            AND b.status = 'approved'::public.approval_status
            AND COALESCE(b.is_deleted, false) = false
          )
          OR app_private.is_org_member(v.organization_id)
          OR app_private.is_platform_admin()
        )
    )
  );
