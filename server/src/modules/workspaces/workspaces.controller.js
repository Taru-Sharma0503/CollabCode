const workspacesService = require('./workspaces.service');
const { createSuccessResponse } = require('../../../../shared/contracts/apiSchemas');
const { SOCKET_EVENTS, ROOMS } = require('../../../../shared/contracts/socketEvents');
const awarenessManager = require('../../collaboration/awarenessManager');

function emitToUser(req, userId, event, payload) {
  const io = req.app.get('io');
  if (io && userId) {
    io.to(ROOMS.user(userId)).emit(event, payload);
  }
}

/**
 * After someone stops being a member, pull their live sockets out of the workspace and
 * document rooms (so they stop receiving its updates) and tell everyone about it.
 */
async function detachUserFromWorkspace(req, workspaceId, userId, reason) {
  const io = req.app.get('io');
  if (!io) return;

  const workspaceRoom = ROOMS.workspace(workspaceId);
  const documentPrefix = `document:${workspaceId}:`;

  try {
    const sockets = await io.in(ROOMS.user(userId)).fetchSockets();
    for (const s of sockets) {
      for (const room of s.rooms) {
        if (room === workspaceRoom || room.startsWith(documentPrefix)) s.leave(room);
      }
      const offline = awarenessManager.removeSocket(workspaceId, userId, s.id);
      if (offline) io.to(workspaceRoom).emit(SOCKET_EVENTS.PRESENCE_UPDATED, offline);
    }
  } catch (err) {
    console.error('[Workspaces] Failed to detach sockets from workspace:', err);
  }

  const payload = { workspaceId, userId, reason };
  io.to(workspaceRoom).emit(SOCKET_EVENTS.MEMBER_LEFT, payload);
  // The user's own other tabs need to know too, and they are no longer in the workspace room.
  io.to(ROOMS.user(userId)).emit(SOCKET_EVENTS.MEMBER_LEFT, payload);
}

class WorkspacesController {
  async list(req, res, next) {
    try {
      const { page, limit } = req.query;
      const result = await workspacesService.listWorkspaces(req.user.id, { page, limit });
      res.status(200).json(createSuccessResponse(result));
    } catch (err) {
      next(err);
    }
  }

  async create(req, res, next) {
    try {
      const { name, description, template } = req.body;
      const workspace = await workspacesService.createWorkspace(req.user.id, { name, description, template });
      res.status(201).json(createSuccessResponse({ workspace }));
    } catch (err) {
      next(err);
    }
  }

  async getById(req, res, next) {
    try {
      const workspace = await workspacesService.getWorkspace(req.params.workspaceId, req.user.id);
      res.status(200).json(createSuccessResponse({ workspace }));
    } catch (err) {
      next(err);
    }
  }

  async update(req, res, next) {
    try {
      const { name, description } = req.body;
      const workspace = await workspacesService.updateWorkspace(req.params.workspaceId, { name, description });
      res.status(200).json(createSuccessResponse({ workspace }));
    } catch (err) {
      next(err);
    }
  }

  async delete(req, res, next) {
    try {
      await workspacesService.deleteWorkspace(req.params.workspaceId);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  }

  async getMembers(req, res, next) {
    try {
      const members = await workspacesService.getMembers(req.params.workspaceId);
      res.status(200).json(createSuccessResponse({ members }));
    } catch (err) {
      next(err);
    }
  }

  async createInvitation(req, res, next) {
    try {
      const { email, role } = req.body;
      const { invitation, inviteeUserId } = await workspacesService.inviteMember(
        req.params.workspaceId,
        req.user.id,
        { email, role },
        req.membership?.role
      );

      // Pop the invitation up live on the invitee's side if they're online. If they
      // aren't (or haven't registered yet), they'll get it on their next login.
      emitToUser(req, inviteeUserId, SOCKET_EVENTS.INVITATION_RECEIVED, { invitation });

      res.status(201).json(createSuccessResponse({
        invitation,
        inviteeRegistered: Boolean(inviteeUserId)
      }));
    } catch (err) {
      next(err);
    }
  }

  async listMyInvitations(req, res, next) {
    try {
      const invitations = await workspacesService.listPendingInvitations(req.user.id);
      res.status(200).json(createSuccessResponse({ invitations }));
    } catch (err) {
      next(err);
    }
  }

  async acceptInvitation(req, res, next) {
    try {
      const { workspace, invitation, inviterUserId, user } = await workspacesService.acceptInvitation(
        req.params.invitationId,
        req.user.id
      );

      emitToUser(req, inviterUserId, SOCKET_EVENTS.INVITATION_RESPONDED, {
        invitationId: invitation.id,
        workspaceId: workspace.id,
        status: invitation.status,
        user
      });

      res.status(200).json(createSuccessResponse({ workspace }));
    } catch (err) {
      next(err);
    }
  }

  async declineInvitation(req, res, next) {
    try {
      const { invitation, workspaceId, inviterUserId, user } = await workspacesService.declineInvitation(
        req.params.invitationId,
        req.user.id
      );

      emitToUser(req, inviterUserId, SOCKET_EVENTS.INVITATION_RESPONDED, {
        invitationId: invitation.id,
        workspaceId,
        status: invitation.status,
        user
      });

      res.status(200).json(createSuccessResponse({ invitation }));
    } catch (err) {
      next(err);
    }
  }

  async updateMemberRole(req, res, next) {
    try {
      const { role } = req.body;
      const member = await workspacesService.updateMemberRole(
        req.params.workspaceId,
        req.params.userId,
        role,
        req.user.id,
        req.membership?.role
      );
      res.status(200).json(createSuccessResponse({ member }));
    } catch (err) {
      next(err);
    }
  }

  async removeMember(req, res, next) {
    try {
      await workspacesService.removeMember(
        req.params.workspaceId,
        req.params.userId,
        req.user.id,
        req.membership?.role
      );
      await detachUserFromWorkspace(req, req.params.workspaceId, req.params.userId, 'removed');
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  }

  async leaveWorkspace(req, res, next) {
    try {
      await workspacesService.leaveWorkspace(req.params.workspaceId, req.user.id);
      await detachUserFromWorkspace(req, req.params.workspaceId, req.user.id, 'left');
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new WorkspacesController();
