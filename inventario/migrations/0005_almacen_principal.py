from django.db import migrations


def crear(apps, schema_editor):
    apps.get_model('inventario', 'Ubicacion').objects.get_or_create(nombre='Almacén principal', defaults={'tipo': 'almacen'})


class Migration(migrations.Migration):
    dependencies = [('inventario', '0004_ubicaciones_traspasos')]
    operations = [migrations.RunPython(crear, migrations.RunPython.noop)]
