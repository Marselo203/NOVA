from django.contrib.auth.models import Group, User
from django.contrib.auth.password_validation import validate_password
from django.db import transaction
from rest_framework import mixins, serializers, viewsets

from .api import FiltrosMixin
from .permisos import ADMIN, JEFE, VENDEDOR, roles


class UsuarioSerializer(serializers.ModelSerializer):
    roles = serializers.ListField(child=serializers.ChoiceField(choices=[ADMIN, JEFE, VENDEDOR]), required=False)
    password = serializers.CharField(write_only=True, required=False, style={'input_type': 'password'})

    class Meta:
        model = User
        fields = ['id', 'username', 'first_name', 'last_name', 'email', 'is_active', 'roles', 'password', 'last_login', 'date_joined']
        read_only_fields = ['last_login', 'date_joined']

    def to_representation(self, user):
        data = super().to_representation(user)
        data['roles'] = sorted(roles(user))
        return data

    def validate_password(self, password):
        validate_password(password, self.instance)
        return password

    def validate(self, data):
        if not self.instance and not data.get('password'):
            raise serializers.ValidationError({'password': 'Obligatoria al crear el usuario.'})
        yo = self.context['request'].user
        # Evita que un admin se deje a sí mismo sin acceso.
        if self.instance == yo and (data.get('is_active') is False or ('roles' in data and ADMIN not in data['roles'])):
            raise serializers.ValidationError({'detail': 'No puedes desactivarte ni quitarte el rol admin.'})
        return data

    @transaction.atomic
    def save(self, **kwargs):
        nuevos_roles = self.validated_data.pop('roles', None)
        password = self.validated_data.pop('password', None)
        user = super().save(**kwargs)
        if password:
            user.set_password(password)
        if nuevos_roles is not None:
            user.is_superuser = user.is_staff = ADMIN in nuevos_roles
            user.groups.set(Group.objects.filter(name__in=nuevos_roles))
        user.save()
        return user


class UsuarioViewSet(FiltrosMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """Solo admin. Los usuarios no se borran (tienen historial): se desactivan."""
    queryset = User.objects.prefetch_related('groups').order_by('username')
    serializer_class = UsuarioSerializer
    filtros = {'activo': 'is_active', 'q': 'username__icontains', 'rol': 'groups__name'}
