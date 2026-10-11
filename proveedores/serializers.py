from rest_framework import serializers

from .models import Contacto, ProductoProveedor, Proveedor


class ContactoSerializer(serializers.ModelSerializer):
    class Meta:
        model = Contacto
        fields = '__all__'


class ProveedorSerializer(serializers.ModelSerializer):
    contactos = ContactoSerializer(many=True, read_only=True)

    class Meta:
        model = Proveedor
        exclude = ['productos']


class ProductoProveedorSerializer(serializers.ModelSerializer):
    producto_nombre = serializers.CharField(source='producto.nombre', read_only=True)
    proveedor_nombre = serializers.CharField(source='proveedor.nombre', read_only=True)

    class Meta:
        model = ProductoProveedor
        fields = '__all__'
