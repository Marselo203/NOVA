from django.db import migrations
from django.db.models import Count

SQL = """
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE OR REPLACE FUNCTION f_unaccent(text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
    RETURN public.unaccent('public.unaccent'::regdictionary, $1);
"""


def unir_plataformas(apps, schema_editor):
    """'PlayStation 5' y 'Playstation 5' pasan a ser una sola: queda la de menor id con el nombre de la más usada."""
    Plataforma = apps.get_model('catalogo', 'Plataforma')
    grupos = {}
    for p in Plataforma.objects.annotate(n=Count('productos')).order_by('id'):
        grupos.setdefault(p.nombre.casefold(), []).append(p)
    for repetidas in grupos.values():
        if len(repetidas) < 2:
            continue
        queda, *sobran = repetidas
        queda.nombre = max(repetidas, key=lambda p: p.n).nombre
        for p in sobran:
            for producto in p.productos.all():
                producto.plataformas.add(queda)
            p.delete()
        queda.save()


class Migration(migrations.Migration):
    dependencies = [('catalogo', '0009_foto_miniatura')]
    operations = [
        migrations.RunSQL(SQL, 'DROP FUNCTION f_unaccent(text);'),
        migrations.RunPython(unir_plataformas, migrations.RunPython.noop),
    ]
