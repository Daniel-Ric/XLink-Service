import express from "express";
import Joi from "joi";

import {jwtMiddleware} from "../utils/jwt.js";
import {asyncHandler} from "../utils/async.js";
import {badRequest} from "../utils/httpError.js";
import {getInboxInvites, updateInboxInvite} from "../services/inboxInvites.service.js";

const router = express.Router();
const listBody = Joi.object({
    pendingOnly: Joi.boolean().strict().default(false)
});
const actionBody = Joi.object({
    invitationId: Joi.string().required(),
    confirm: Joi.boolean().valid(true).strict().required()
});

function inviteAuth(req) {
    return {xblToken: req.headers["x-xbl-user-token"], user: req.user};
}

router.post("/invites", jwtMiddleware, asyncHandler(async (req, res) => {
    const {value, error} = listBody.validate(req.body ?? {});
    if (error) throw badRequest(error.message);
    res.json(await getInboxInvites(inviteAuth(req), value));
}));

function inviteAction(action) {
    return asyncHandler(async (req, res) => {
        const {value, error} = actionBody.validate(req.body ?? {});
        if (error) throw badRequest(error.message);
        res.json(await updateInboxInvite(inviteAuth(req), action, value));
    });
}

router.post("/invites/accept", jwtMiddleware, inviteAction("accept"));
router.post("/invites/reject", jwtMiddleware, inviteAction("reject"));
router.post("/invites/delete", jwtMiddleware, inviteAction("delete"));

export default router;
