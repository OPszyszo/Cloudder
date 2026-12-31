-- Private Storage can resolve downloads through a metadata check before sending bytes.
-- Restrict both operations to the same session, profile and content visibility rules.
alter policy cloudder_download on storage.objects using (
  bucket_id = 'cloudder'
  and (select storage.allow_only_operation('storage.object.get_authenticated')
           or storage.allow_only_operation('storage.object.get_authenticated_info'))
  and (select private.allowed()) and private.media_visible(name)
);
