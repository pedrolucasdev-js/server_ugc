INSERT INTO [dbo].[categories] ([name], [slug], [asset_type], [status], [updated_at])
SELECT seed.[name], seed.[slug], seed.[asset_type], N'active', SYSUTCDATETIME()
FROM (VALUES
    (N'Efeitos visuais — Magia', N'efeitos-visuais-magia', N'other'),
    (N'Mapas — Cidades', N'mapas-cidades', N'other'),
    (N'Texturas — VFX', N'texturas-vfx', N'other'),
    (N'Scripts — Sistemas', N'scripts-sistemas', N'other'),
    (N'Pacote de animações personalizável', N'pacote-de-animacoes-personalizavel', N'other')
) AS seed ([name], [slug], [asset_type])
WHERE NOT EXISTS (
    SELECT 1
    FROM [dbo].[categories] AS existing
    WHERE existing.[slug] = seed.[slug] OR existing.[name] = seed.[name]
);
