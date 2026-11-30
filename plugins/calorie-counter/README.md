# Calorie Counter plugin

Log meals, home cooking and body weight with your Calorie Counter account, and
follow each person's daily calorie and macro goals, by chatting with an
assistant. You see a preview before a meal is saved.

The plugin adds:

- The **Calorie Counter server**, which you sign in to with your own account. It
  can only see households you belong to.
- The **get-started skill**, which helps you choose your household, person and
  time zone, and remembers them only if you ask.

## Install in Claude Code

```text
/plugin install calorie-counter --marketplace rczobor/calorie-counter
```

Then run `/mcp`, choose the Calorie Counter server and sign in.

## Try it

- "Help me set up meal logging."
- "Preview 300 g of the chili I cooked yesterday for lunch."
- "How many calories do I have left today?"
- "I cooked 2 kg of pumpkin down to 1.2 kg. Record it, then log my 300 g."

## Good to know

Calories, macros and goals are estimates, not medical advice. The assistant
cannot delete meals or weights or edit recipes; use the app for those. To end
the plugin's access, open the app's Settings, AI assistants, and choose
Disconnect. Your records stay.

[Support](https://calorie-counter-virid.vercel.app/support) ·
[Privacy](https://calorie-counter-virid.vercel.app/privacy) ·
[Terms](https://calorie-counter-virid.vercel.app/terms)

The files in this plugin folder are MIT licensed. The rest of the repository is
not.
