from django.db import migrations

TIPOS = [('accesorio', 'Accesorio'), ('videojuego', 'Videojuego'), ('consola', 'Consola'), ('electronico', 'Electrónico'), ('otro', 'Otro')]


def crear(apps, schema_editor):
    TipoProducto = apps.get_model('catalogo', 'TipoProducto')
    for codigo, nombre in TIPOS:
        TipoProducto.objects.get_or_create(codigo=codigo, defaults={'nombre': nombre})


class Migration(migrations.Migration):
    dependencies = [('catalogo', '0001_initial')]
    operations = [migrations.RunPython(crear, migrations.RunPython.noop)]
