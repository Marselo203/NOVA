from django.db import migrations


def crear(apps, schema_editor):
    Group = apps.get_model('auth', 'Group')
    for nombre in ('vendedor', 'jefe_ventas'):
        Group.objects.get_or_create(name=nombre)


class Migration(migrations.Migration):
    dependencies = [('catalogo', '0002_tipos_iniciales'), ('auth', '0012_alter_user_first_name_max_length')]
    operations = [migrations.RunPython(crear, migrations.RunPython.noop)]
