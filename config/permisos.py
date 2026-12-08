from rest_framework.permissions import BasePermission

# Roles: admin = superusuario (todo). Los demás son grupos de Django con el mismo nombre.
ADMIN, JEFE, VENDEDOR = 'admin', 'jefe_ventas', 'vendedor'
LECTURA = ('list', 'retrieve')
ESCRITURA = ('create', 'update', 'partial_update')


def roles(user):
    if not user.is_authenticated:
        return set()
    nombres = {g.name for g in user.groups.all()}  # usa el prefetch si lo hay
    return nombres | {ADMIN} if user.is_superuser else nombres


def es_admin(user):
    return ADMIN in roles(user)


def es_jefe(user):
    """Jefe de ventas o admin: fijan precios y ven costos de compra."""
    return bool(roles(user) & {ADMIN, JEFE})


def permitir(roles_permitidos, *acciones):
    return {accion: set(roles_permitidos) for accion in acciones}


class PorRol(BasePermission):
    """Cada vista declara `permisos = {'accion': {roles}}`. Lo no declarado queda solo para admin."""
    def has_permission(self, request, view):
        if not request.user.is_authenticated:
            return False
        if request.user.is_superuser:
            return True
        return bool(roles(request.user) & getattr(view, 'permisos', {}).get(view.action, set()))
